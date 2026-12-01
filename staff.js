// staff.js — Staff-paneel v2 voor TS SERVICES (discord.js v14)
// Gebruik: import setupStaff from './staff.js';  setupStaff(client);
// Commando: !staff
//
// Nieuw in v2: Bestellingen, To-do en Instellingen (welkomstkaart aan/uit + kanaal).
//
// Environment variables (Render):
//   OWNER_ID / OWNER_ID1        -> eigenaar(s): omzet, verwijderen en instellingen
//   STAFF_ROLE_IDS              -> staff-rol ID's, gescheiden door komma's
//   STAFF_LOG_CHANNEL_ID        -> (optioneel) kanaal voor staff-logs
//   TICKET_CATEGORY_ID          -> (optioneel) categorie waar tickets in staan
//   UPSTASH_URL / UPSTASH_TOKEN -> bewaart data na herstart

import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder,
} from 'discord.js';
import fs from 'fs';

const COLOR = 0x00BFFF;
const OWNER_IDS = `${process.env.OWNER_ID || ''},${process.env.OWNER_ID1 || ''}`.split(',').map(s => s.trim()).filter(Boolean);
// Zelfde staff-rol, bestelkanaal en ticketcategorie als in orders.js (met env als override)
const STAFF_ROLE_IDS = `${process.env.STAFF_ROLE_IDS || ''},1574053745938014310`.split(',').map(s => s.trim()).filter(Boolean);
const LOG_CHANNEL_ID = process.env.STAFF_LOG_CHANNEL_ID;
const TICKET_CATEGORY_ID = process.env.TICKET_CATEGORY_ID || '1574183173259005952';
const ORDERS_CHANNEL_ID = process.env.ORDERS_CHANNEL_ID || '1576724799495868536';
const UP_URL = process.env.UPSTASH_URL;
const UP_TOKEN = process.env.UPSTASH_TOKEN;
const KEY = 'ts:staff';
const FILE = './staff-data.json';

// ---------- Data ----------
const SEED = {
  sales: [
    { item: 'AI systeem', amount: 4.40, method: 'Tikkie', review: true },
    { item: 'Custom animated banner', amount: 1.50, method: 'Tikkie', review: true },
    { item: 'Custom pfp', amount: 0.25, method: 'Tikkie', review: true },
    { item: 'Custom (non animated) pfp', amount: 0.25, method: 'Giveaway', review: true },
  ],
  warns: {},
  logs: [],
  todos: [],
  settings: { welcomeEnabled: true, welcomeChannel: '1573473602240512051' },
};
let data = null;

function normalize() {
  data.sales ||= [];
  data.warns ||= {};
  data.logs ||= [];
  delete data.orders; // bestellingen komen nu uit het ticketsysteem (orders.js)
  data.todos ||= [];
  data.settings ||= {};
  if (data.settings.welcomeEnabled === undefined) data.settings.welcomeEnabled = true;
  data.settings.welcomeChannel ||= '1573473602240512051';
}

async function load() {
  if (data) return;
  try {
    if (UP_URL && UP_TOKEN) {
      const r = await fetch(UP_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${UP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(['GET', KEY]),
      });
      const j = await r.json();
      if (j.result) { data = JSON.parse(j.result); normalize(); return; }
    } else if (fs.existsSync(FILE)) {
      data = JSON.parse(fs.readFileSync(FILE, 'utf8')); normalize(); return;
    }
  } catch (e) { console.error('[staff] laden mislukt:', e.message); }
  data = JSON.parse(JSON.stringify(SEED));
  await save();
}

async function save() {
  try {
    if (UP_URL && UP_TOKEN) {
      await fetch(UP_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${UP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(['SET', KEY, JSON.stringify(data)]),
      });
    } else {
      fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
    }
  } catch (e) { console.error('[staff] opslaan mislukt:', e.message); }
}

// Wordt door welcome.js gebruikt
export async function getSettings() {
  await load();
  return data.settings;
}

// ---------- Helpers ----------
const eur = n => `€${Number(n).toFixed(2).replace('.', ',')}`;
const total = () => data.sales.reduce((s, x) => s + x.amount, 0);
const isOwner = m => OWNER_IDS.includes(m.id);
const isStaff = m => isOwner(m) || m.permissions?.has('Administrator') || m.roles?.cache.some(r => STAFF_ROLE_IDS.includes(r.id));
const ts = d => `<t:${Math.floor(new Date(d).getTime() / 1000)}:R>`;
const parseAmount = s => { const n = parseFloat(String(s).replace(',', '.').replace('€', '')); return Number.isFinite(n) && n >= 0 ? n : null; };
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function openTickets(guild) {
  return guild.channels.cache.filter(c =>
    c.type === 0 && (TICKET_CATEGORY_ID ? c.parentId === TICKET_CATEGORY_ID : c.name.toLowerCase().startsWith('ticket'))
  );
}

// ---------- Koppeling met orders.js ----------
// Leest bestellingen uit het bestelkanaal (embeds van orders.js) en de voortgang uit de ticketkanalen.
const STAPPEN = [
  { emoji: '📥', naam: 'Ontvangen' },
  { emoji: '🔍', naam: 'In behandeling' },
  { emoji: '🔨', naam: 'Bezig' },
  { emoji: '⏳', naam: 'Bijna klaar' },
  { emoji: '✅', naam: 'Klaar' },
];
const fieldVal = (e, name) => e?.fields?.find(f => f.name === name)?.value;

async function fetchOrders(guild) {
  const ch = await guild.channels.fetch(ORDERS_CHANNEL_ID).catch(() => null);
  if (!ch?.isTextBased()) return null;
  const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
  if (!msgs) return null;

  const orders = [];
  for (const m of msgs.values()) { // nieuw -> oud
    const e = m.embeds[0];
    if (!e?.title?.includes('Nieuwe bestelling')) continue;
    const o = {
      ref: (fieldVal(e, 'Bestelnummer') || '').replace('#', ''),
      dienst: fieldVal(e, 'Dienst') || '-',
      klant: fieldVal(e, 'Klant') || '-',
      at: m.createdTimestamp,
      state: 'wacht',
      ticketId: null,
      stap: null,
    };
    if (fieldVal(e, 'Afgewezen')) o.state = 'afgewezen';
    else if (fieldVal(e, 'Geaccepteerd')) {
      o.state = 'actief';
      o.ticketId = fieldVal(e, 'Geaccepteerd').match(/<#(\d+)>/)?.[1] || null;
    }
    orders.push(o);
    if (orders.length >= 25) break;
  }

  // voortgang uit het eerste bericht van elk ticket
  await Promise.all(orders.filter(o => o.state === 'actief').map(async (o) => {
    const t = o.ticketId && guild.channels.cache.get(o.ticketId);
    if (!t) { o.state = 'gesloten'; return; }
    const first = await t.messages.fetch({ limit: 1, after: '0' }).catch(() => null);
    const vg = fieldVal(first?.first()?.embeds[0], 'Voortgang');
    if (vg) o.stap = Math.max(0, (vg.match(/▰/g) || []).length - 1);
    if (o.stap === STAPPEN.length - 1) o.state = 'klaar';
  }));
  return orders;
}

async function addLog(guild, text) {
  data.logs.unshift({ text, at: Date.now() });
  data.logs = data.logs.slice(0, 50);
  await save();
  if (LOG_CHANNEL_ID) {
    const ch = guild.channels.cache.get(LOG_CHANNEL_ID);
    if (ch) ch.send({ embeds: [new EmbedBuilder().setColor(COLOR).setDescription(text).setTimestamp()] }).catch(() => {});
  }
}

const backRow = () => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
);

const input = (id, label, style = TextInputStyle.Short, required = true, placeholder) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required);
  if (placeholder) t.setPlaceholder(placeholder);
  return new ActionRowBuilder().addComponents(t);
};

// ---------- Views ----------
function mainView(guild, member) {
  const naam = member?.displayName || 'staff';
  const rang = member && isOwner(member) ? '👑 Eigenaar' : '🛡️ Staff';
  const openTodos = data.todos.filter(t => !t.done).length;
  const embed = new EmbedBuilder().setColor(COLOR)
    .setAuthor({ name: 'TS SERVICES', iconURL: guild.iconURL() || undefined })
    .setTitle('🛠️ Staff paneel')
    .setThumbnail(guild.iconURL() || null)
    .setDescription(
      `Welkom, **${naam}**! 👋\n` +
      'Hier beheer je alles van **TS SERVICES** op één plek.\n' +
      'Kies hieronder in het menu waar je mee aan de slag wilt.\n\u200b'
    )
    .addFields(
      { name: '👥  Leden', value: 'Zoek een lid, bekijk het profiel en waarschuw, geef een timeout, kick of ban.' },
      { name: '🖥️  Server-info', value: 'Statistieken en status van de server en de bot.' },
      { name: '🎫  Tickets', value: 'Bekijk welke tickets er open staan.' },
      { name: '📦  Bestellingen', value: 'Live overzicht van bestellingen en voortgang uit het ticketsysteem.' },
      { name: '✅  To-do', value: `Takenlijst voor het team. **${openTodos}** open.` },
      { name: '💰  Opbrengst', value: 'Overzicht van de verkopen. Alleen de eigenaar kan dit aanpassen.' },
      { name: '⚙️  Instellingen', value: 'Welkomstkaart en configuratie.' },
      { name: '📜  Logs', value: 'De laatste acties van het team.' },
    )
    .setFooter({ text: `${rang} • Alleen zichtbaar voor staff` })
    .setTimestamp();
  const menu = new StringSelectMenuBuilder().setCustomId('st:menu').setPlaceholder('📂  Kies een onderdeel...').addOptions(
    { label: 'Leden', value: 'members', emoji: '👥', description: 'Zoeken, waarschuwen, timeout, kick, ban' },
    { label: 'Server-info', value: 'server', emoji: '🖥️', description: 'Statistieken van de server' },
    { label: 'Tickets', value: 'tickets', emoji: '🎫', description: 'Open tickets bekijken' },
    { label: 'Bestellingen', value: 'orders', emoji: '📦', description: 'Bestellingen en voortgang (live)' },
    { label: 'To-do', value: 'todo', emoji: '✅', description: 'Takenlijst van het team' },
    { label: 'Opbrengst', value: 'revenue', emoji: '💰', description: 'Verkopen en omzet' },
    { label: 'Instellingen', value: 'settings', emoji: '⚙️', description: 'Welkomstkaart en configuratie' },
    { label: 'Logs', value: 'logs', emoji: '📜', description: 'Laatste staff-acties' },
  );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

function serverView(guild, client) {
  const ch = guild.channels.cache;
  const embed = new EmbedBuilder().setColor(COLOR).setTitle(`🖥️ ${guild.name}`)
    .setThumbnail(guild.iconURL())
    .addFields(
      { name: 'Leden', value: String(guild.memberCount), inline: true },
      { name: 'Bots (in cache)', value: String(guild.members.cache.filter(m => m.user.bot).size), inline: true },
      { name: 'Rollen', value: String(guild.roles.cache.size), inline: true },
      { name: 'Tekstkanalen', value: String(ch.filter(c => c.type === 0).size), inline: true },
      { name: 'Voicekanalen', value: String(ch.filter(c => c.type === 2).size), inline: true },
      { name: 'Boosts', value: `${guild.premiumSubscriptionCount || 0} (level ${guild.premiumTier})`, inline: true },
      { name: 'Aangemaakt', value: ts(guild.createdAt), inline: true },
      { name: 'Bot ping', value: `${Math.round(client.ws.ping)} ms`, inline: true },
      { name: 'Bot online sinds', value: ts(Date.now() - client.uptime), inline: true },
    );
  return { embeds: [embed], components: [backRow()] };
}

function ticketsView(guild) {
  const list = [...openTickets(guild).values()];
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('🎫 Open tickets')
    .setDescription(list.length
      ? list.slice(0, 20).map(c => {
        const owner = c.topic?.match(/^ticket:(\d+)/)?.[1];
        return `<#${c.id}>${owner ? ` • <@${owner}>` : ''} • geopend ${ts(c.createdAt)}`;
      }).join('\n')
      : 'Geen open tickets. 🎉')
    .setFooter({ text: `${list.length} open` });
  return { embeds: [embed], components: [backRow()] };
}

async function ordersView(guild) {
  const orders = await fetchOrders(guild);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('st:order_refresh').setLabel('Verversen').setEmoji('🔄').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setLabel('Bestel-kanaal').setEmoji('🛒').setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${guild.id}/${ORDERS_CHANNEL_ID}`),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  if (!orders) {
    const embed = new EmbedBuilder().setColor(COLOR).setTitle('📦 Bestellingen')
      .setDescription('❌ Ik kan het bestel-kanaal niet lezen. Heeft de bot toegang (kanaal bekijken + berichtgeschiedenis)?');
    return { embeds: [embed], components: [row] };
  }

  const label = (o) => {
    if (o.state === 'wacht') return '🟡 Wacht op beoordeling';
    if (o.state === 'afgewezen') return '🔴 Afgewezen';
    if (o.state === 'gesloten') return '⚫ Ticket gesloten';
    const s = STAPPEN[o.stap ?? 0];
    return `${s.emoji} ${s.naam}`;
  };
  const lines = orders.slice(0, 12).map(o =>
    `**#${o.ref}** ${label(o)}\n└ ${cut(o.dienst, 40)} • ${o.klant}${o.ticketId && o.state !== 'gesloten' ? ` • <#${o.ticketId}>` : ''} • ${ts(o.at)}`);
  const count = (...st) => orders.filter(o => st.includes(o.state)).length;
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('📦 Bestellingen')
    .setDescription(lines.join('\n') || 'Nog geen bestellingen.')
    .addFields(
      { name: '🟡 Wachtend', value: String(count('wacht')), inline: true },
      { name: '🔵 Lopend', value: String(count('actief')), inline: true },
      { name: '✅ Afgerond', value: String(count('klaar', 'gesloten')), inline: true },
      { name: '🔴 Afgewezen', value: String(count('afgewezen')), inline: true },
    )
    .setFooter({ text: `Live uit het ticketsysteem • laatste ${orders.length} bestellingen` });
  return { embeds: [embed], components: [row] };
}

function todoView() {
  const lines = data.todos.slice(0, 20).map((t, n) =>
    `**${n + 1}.** ${t.done ? '✅ ~~' + cut(t.text, 80) + '~~' : '⬜ ' + cut(t.text, 80)} • <@${t.by}>`);
  const open = data.todos.filter(t => !t.done).length;
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('✅ To-do')
    .setDescription(lines.join('\n') || 'Niets te doen. 🎉')
    .setFooter({ text: `${open} open • ${data.todos.length - open} klaar` });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('st:todo_add').setLabel('Toevoegen').setEmoji('➕').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('st:todo_toggle').setLabel('Afvinken').setEmoji('☑️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('st:todo_clear').setLabel('Klaar opruimen').setEmoji('🧹').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

function settingsView(guild, member) {
  const owner = isOwner(member);
  const s = data.settings;
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('⚙️ Instellingen')
    .addFields(
      { name: 'Welkomstkaart', value: s.welcomeEnabled ? '🟢 Aan' : '🔴 Uit', inline: true },
      { name: 'Welkomstkanaal', value: `<#${s.welcomeChannel}>`, inline: true },
      { name: 'Log-kanaal', value: LOG_CHANNEL_ID ? `<#${LOG_CHANNEL_ID}>` : 'Niet ingesteld', inline: true },
      { name: 'Ticket-categorie', value: TICKET_CATEGORY_ID ? `<#${TICKET_CATEGORY_ID}>` : 'Op naam (ticket...)', inline: true },
      { name: 'Staff-rollen', value: STAFF_ROLE_IDS.length ? STAFF_ROLE_IDS.map(id => `<@&${id}>`).join(' ') : 'Geen ingesteld', inline: true },
      { name: 'Data-opslag', value: UP_URL && UP_TOKEN ? 'Upstash' : 'Lokaal bestand', inline: true },
    )
    .setFooter({ text: owner ? 'Jij (eigenaar) kunt de welkomstkaart aanpassen' : 'Alleen de eigenaar kan instellingen aanpassen' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('st:set_welcome').setLabel(s.welcomeEnabled ? 'Welkom uitzetten' : 'Welkom aanzetten').setEmoji('👋').setStyle(ButtonStyle.Primary).setDisabled(!owner),
    new ButtonBuilder().setCustomId('st:set_channel').setLabel('Kanaal wijzigen').setEmoji('📣').setStyle(ButtonStyle.Secondary).setDisabled(!owner),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

function revenueView(member) {
  const owner = isOwner(member);
  const lines = data.sales.map((s, n) =>
    `**${n + 1}.** ${s.item} — **${eur(s.amount)}** • ${s.method}${s.review ? ' • ✅ review' : ''}`);
  const avg = data.sales.length ? total() / data.sales.length : 0;
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('💰 Opbrengst')
    .setDescription(lines.join('\n') || 'Nog geen verkopen.')
    .addFields(
      { name: 'Totaal', value: eur(total()), inline: true },
      { name: 'Verkopen', value: String(data.sales.length), inline: true },
      { name: 'Gemiddeld', value: eur(avg), inline: true },
    )
    .setFooter({ text: owner ? 'Jij (eigenaar) kunt bedragen aanpassen' : 'Alleen de eigenaar kan bedragen aanpassen' });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('st:sale_add').setLabel('Toevoegen').setEmoji('➕').setStyle(ButtonStyle.Success).setDisabled(!owner),
    new ButtonBuilder().setCustomId('st:sale_edit').setLabel('Bewerken').setEmoji('✏️').setStyle(ButtonStyle.Primary).setDisabled(!owner),
    new ButtonBuilder().setCustomId('st:sale_del').setLabel('Verwijderen').setEmoji('🗑️').setStyle(ButtonStyle.Danger).setDisabled(!owner),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

function logsView() {
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('📜 Laatste acties')
    .setDescription(data.logs.slice(0, 15).map(l => `${ts(l.at)} — ${l.text}`).join('\n') || 'Nog geen acties.');
  return { embeds: [embed], components: [backRow()] };
}

function membersView() {
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('👥 Leden')
    .setDescription('Zoek een lid op naam of ID om het profiel te bekijken en te modereren.');
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('st:member_search').setLabel('Lid zoeken').setEmoji('🔎').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

function profileView(member) {
  const warns = data.warns[member.id] || [];
  const embed = new EmbedBuilder().setColor(COLOR).setTitle(member.user.tag)
    .setThumbnail(member.displayAvatarURL())
    .addFields(
      { name: 'ID', value: member.id, inline: true },
      { name: 'Account gemaakt', value: ts(member.user.createdAt), inline: true },
      { name: 'Gejoined', value: member.joinedAt ? ts(member.joinedAt) : '?', inline: true },
      { name: 'Waarschuwingen', value: String(warns.length), inline: true },
      { name: 'Timeout', value: member.isCommunicationDisabled() ? `tot ${ts(member.communicationDisabledUntil)}` : 'Nee', inline: true },
      { name: 'Rollen', value: member.roles.cache.filter(r => r.id !== member.guild.id).map(r => `<@&${r.id}>`).join(' ') || 'Geen' },
    );
  const mk = (a, label, emoji, style) => new ButtonBuilder().setCustomId(`st:act:${a}:${member.id}`).setLabel(label).setEmoji(emoji).setStyle(style);
  const row = new ActionRowBuilder().addComponents(
    mk('warn', 'Warn', '⚠️', ButtonStyle.Secondary),
    mk('timeout', 'Timeout', '⏳', ButtonStyle.Primary),
    mk('kick', 'Kick', '👢', ButtonStyle.Danger),
    mk('ban', 'Ban', '🔨', ButtonStyle.Danger),
  );
  return { embeds: [embed], components: [row, backRow()] };
}

// ---------- Moderatie ----------
async function doAction(i, action, userId, reason, minutes) {
  const target = await i.guild.members.fetch(userId).catch(() => null);
  if (target && !isOwner(i.member) && target.roles.highest.position >= i.member.roles.highest.position)
    return '❌ Je kunt geen lid met een gelijke of hogere rol modereren.';
  if (userId === i.user.id) return '❌ Je kunt dit niet bij jezelf doen.';
  try {
    if (action === 'warn') {
      (data.warns[userId] ||= []).push({ reason, by: i.user.id, at: Date.now() });
      await addLog(i.guild, `⚠️ <@${i.user.id}> waarschuwde <@${userId}>: ${reason}`);
      return `✅ <@${userId}> is gewaarschuwd.`;
    }
    if (!target && action !== 'ban') return '❌ Lid niet gevonden.';
    if (action === 'timeout') {
      if (!target.moderatable) return '❌ Ik kan dit lid geen timeout geven.';
      await target.timeout(minutes * 60 * 1000, reason);
      await addLog(i.guild, `⏳ <@${i.user.id}> gaf <@${userId}> ${minutes} min timeout: ${reason}`);
      return `✅ Timeout van ${minutes} minuten gegeven.`;
    }
    if (action === 'kick') {
      if (!target.kickable) return '❌ Ik kan dit lid niet kicken.';
      await target.kick(reason);
      await addLog(i.guild, `👢 <@${i.user.id}> kickte <@${userId}>: ${reason}`);
      return '✅ Lid is gekickt.';
    }
    if (action === 'ban') {
      if (target && !target.bannable) return '❌ Ik kan dit lid niet bannen.';
      await i.guild.members.ban(userId, { reason });
      await addLog(i.guild, `🔨 <@${i.user.id}> bande <@${userId}>: ${reason}`);
      return '✅ Lid is geband.';
    }
  } catch (e) { return `❌ Mislukt: ${e.message}`; }
}

// ---------- Registratie ----------
export default function setupStaff(client) {
  client.on('messageCreate', async (m) => {
    if (m.author.bot || !m.guild || m.content.trim().toLowerCase() !== '!staff') return;
    if (!isStaff(m.member)) return;
    await load();
    await m.reply(mainView(m.guild, m.member));
  });

  client.on('interactionCreate', async (i) => {
    if (!i.customId || !i.customId.startsWith('st:')) return;
    if (!i.guild || !isStaff(i.member)) return i.reply({ content: '❌ Alleen staff.', ephemeral: true });
    await load();
    const [, key, a, b] = i.customId.split(':');
    const ownerOnly = () => i.reply({ content: '❌ Alleen de eigenaar kan dit.', ephemeral: true });

    try {
      // Selectmenu
      if (i.isStringSelectMenu() && key === 'menu') {
        const v = i.values[0];
        if (v === 'members') return i.update(membersView());
        if (v === 'server') return i.update(serverView(i.guild, client));
        if (v === 'tickets') return i.update(ticketsView(i.guild));
        if (v === 'orders') { await i.deferUpdate(); return i.editReply(await ordersView(i.guild)); }
        if (v === 'todo') return i.update(todoView());
        if (v === 'revenue') return i.update(revenueView(i.member));
        if (v === 'settings') return i.update(settingsView(i.guild, i.member));
        if (v === 'logs') return i.update(logsView());
      }

      // Knoppen
      if (i.isButton()) {
        if (key === 'home') return i.update(mainView(i.guild, i.member));

        // Omzet (eigenaar)
        if (key.startsWith('sale_')) {
          if (!isOwner(i.member)) return ownerOnly();
          if (key === 'sale_add') return i.showModal(new ModalBuilder().setCustomId('st:m_sale_add').setTitle('Verkoop toevoegen').addComponents(
            input('item', 'Product'), input('amount', 'Bedrag (bijv. 4,40)'), input('method', 'Betaalmethode', TextInputStyle.Short, false, 'Tikkie / PayPal / ...')));
          if (key === 'sale_edit') return i.showModal(new ModalBuilder().setCustomId('st:m_sale_edit').setTitle('Verkoop bewerken').addComponents(
            input('nr', 'Nummer van de verkoop'), input('amount', 'Nieuw bedrag', TextInputStyle.Short, false),
            input('item', 'Nieuw product', TextInputStyle.Short, false), input('method', 'Nieuwe methode', TextInputStyle.Short, false)));
          if (key === 'sale_del') return i.showModal(new ModalBuilder().setCustomId('st:m_sale_del').setTitle('Verkoop verwijderen').addComponents(
            input('nr', 'Nummer van de verkoop')));
        }

        // Bestellingen
        if (key === 'order_refresh') { await i.deferUpdate(); return i.editReply(await ordersView(i.guild)); }

        // To-do
        if (key === 'todo_add') return i.showModal(new ModalBuilder().setCustomId('st:m_todo_add').setTitle('Taak toevoegen').addComponents(
          input('text', 'Taak', TextInputStyle.Paragraph)));
        if (key === 'todo_toggle') return i.showModal(new ModalBuilder().setCustomId('st:m_todo_toggle').setTitle('Taak afvinken').addComponents(
          input('nr', 'Nummer van de taak')));
        if (key === 'todo_clear') {
          const before = data.todos.length;
          data.todos = data.todos.filter(t => !t.done);
          await save();
          if (before !== data.todos.length) await addLog(i.guild, `🧹 <@${i.user.id}> ruimde ${before - data.todos.length} afgeronde taken op`);
          return i.update(todoView());
        }

        // Instellingen (eigenaar)
        if (key === 'set_welcome') {
          if (!isOwner(i.member)) return ownerOnly();
          data.settings.welcomeEnabled = !data.settings.welcomeEnabled;
          await addLog(i.guild, `👋 <@${i.user.id}> zette de welkomstkaart ${data.settings.welcomeEnabled ? 'aan' : 'uit'}`);
          return i.update(settingsView(i.guild, i.member));
        }
        if (key === 'set_channel') {
          if (!isOwner(i.member)) return ownerOnly();
          return i.showModal(new ModalBuilder().setCustomId('st:m_set_channel').setTitle('Welkomstkanaal').addComponents(
            input('channel', 'Kanaal-ID', TextInputStyle.Short, true, data.settings.welcomeChannel)));
        }

        if (key === 'member_search') return i.showModal(new ModalBuilder().setCustomId('st:m_member').setTitle('Lid zoeken').addComponents(
          input('q', 'Naam of gebruikers-ID')));

        if (key === 'act') {
          const modal = new ModalBuilder().setCustomId(`st:m_act:${a}:${b}`).setTitle(`${a.toUpperCase()} bevestigen`);
          modal.addComponents(input('reason', 'Reden', TextInputStyle.Paragraph, true));
          if (a === 'timeout') modal.addComponents(input('minutes', 'Duur in minuten', TextInputStyle.Short, true, '60'));
          return i.showModal(modal);
        }
      }

      // Modals
      if (i.isModalSubmit()) {
        // Omzet
        if (key === 'm_sale_add' || key === 'm_sale_edit' || key === 'm_sale_del') {
          if (!isOwner(i.member)) return ownerOnly();
          if (key === 'm_sale_add') {
            const amount = parseAmount(i.fields.getTextInputValue('amount'));
            if (amount === null) return i.reply({ content: '❌ Ongeldig bedrag.', ephemeral: true });
            data.sales.push({ item: i.fields.getTextInputValue('item'), amount, method: i.fields.getTextInputValue('method') || '-', review: false });
            await addLog(i.guild, `💰 Verkoop toegevoegd: ${i.fields.getTextInputValue('item')} (${eur(amount)})`);
          } else {
            const idx = parseInt(i.fields.getTextInputValue('nr'), 10) - 1;
            const s = data.sales[idx];
            if (!s) return i.reply({ content: '❌ Die verkoop bestaat niet.', ephemeral: true });
            if (key === 'm_sale_del') {
              data.sales.splice(idx, 1);
              await addLog(i.guild, `🗑️ Verkoop verwijderd: ${s.item} (${eur(s.amount)})`);
            } else {
              const amt = i.fields.getTextInputValue('amount');
              if (amt) { const n = parseAmount(amt); if (n === null) return i.reply({ content: '❌ Ongeldig bedrag.', ephemeral: true }); s.amount = n; }
              const item = i.fields.getTextInputValue('item'); if (item) s.item = item;
              const method = i.fields.getTextInputValue('method'); if (method) s.method = method;
              await addLog(i.guild, `✏️ Verkoop #${idx + 1} aangepast: ${s.item} (${eur(s.amount)})`);
            }
          }
          await save();
          return i.update(revenueView(i.member));
        }

        // To-do
        if (key === 'm_todo_add') {
          data.todos.push({ text: i.fields.getTextInputValue('text'), done: false, by: i.user.id, at: Date.now() });
          if (data.todos.length > 40) data.todos = data.todos.slice(-40);
          await save();
          return i.update(todoView());
        }
        if (key === 'm_todo_toggle') {
          const t = data.todos[parseInt(i.fields.getTextInputValue('nr'), 10) - 1];
          if (!t) return i.reply({ content: '❌ Die taak bestaat niet.', ephemeral: true });
          t.done = !t.done;
          await save();
          return i.update(todoView());
        }

        // Instellingen
        if (key === 'm_set_channel') {
          if (!isOwner(i.member)) return ownerOnly();
          const id = i.fields.getTextInputValue('channel').trim().replace(/[<#>]/g, '');
          const ch = i.guild.channels.cache.get(id);
          if (!ch || !ch.isTextBased()) return i.reply({ content: '❌ Dat is geen geldig tekstkanaal in deze server.', ephemeral: true });
          data.settings.welcomeChannel = id;
          await addLog(i.guild, `📣 <@${i.user.id}> zette het welkomstkanaal op <#${id}>`);
          return i.update(settingsView(i.guild, i.member));
        }

        // Leden
        if (key === 'm_member') {
          const q = i.fields.getTextInputValue('q').trim();
          let member = /^\d{15,25}$/.test(q) ? await i.guild.members.fetch(q).catch(() => null) : null;
          if (!member) member = (await i.guild.members.search({ query: q, limit: 1 }).catch(() => null))?.first();
          if (!member) return i.reply({ content: '❌ Geen lid gevonden.', ephemeral: true });
          return i.update(profileView(member));
        }

        if (key === 'm_act') {
          const reason = i.fields.getTextInputValue('reason');
          let minutes = 0;
          if (a === 'timeout') {
            minutes = parseInt(i.fields.getTextInputValue('minutes'), 10);
            if (!minutes || minutes < 1 || minutes > 40320) return i.reply({ content: '❌ Kies 1 tot 40320 minuten.', ephemeral: true });
          }
          const msg = await doAction(i, a, b, reason, minutes);
          return i.reply({ content: msg, ephemeral: true });
        }
      }
    } catch (e) {
      console.error('[staff]', e);
      if (!i.replied && !i.deferred) i.reply({ content: '❌ Er ging iets mis.', ephemeral: true }).catch(() => {});
    }
  });
}
