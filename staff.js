// Gebruik: import setupStaff from './staff.js';  setupStaff(client);
// Commando: !staff  (paneel)  en  -help  (alle staff-commando's)
//
// v4: embed generator (menu + -embed), giveaway-commando's in de commandolijst en een extra eigenaar.
//
// Environment variables (Render):
//   OWNER_ID / OWNER_ID1        -> eigenaar(s): omzet, verwijderen en instellingen
//   STAFF_ROLE_IDS              -> staff-rol ID's, gescheiden door komma's
//   STAFF_LOG_CHANNEL_ID        -> (optioneel) kanaal voor staff-logs
//   TICKET_CATEGORY_ID          -> (optioneel) categorie waar tickets in staan
//   UPSTASH_URL / UPSTASH_TOKEN -> bewaart data na herstart

import { setupTicketGen, ticketView } from './ticketgen.js';
import { laadCfg } from './ticketcfg.js';
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder,
} from 'discord.js';
import fs from 'fs';
import { embedView, setupEmbedGen } from './embedgen.js';

const COLOR = 0x00BFFF;
// Vaste eigenaars (naast OWNER_ID / OWNER_ID1 uit Render). Mag een gebruikers-ID of een rol-ID zijn.
const EXTRA_OWNER_IDS = ['1225090851353657490'];
const OWNER_IDS = `${process.env.OWNER_ID || ''},${process.env.OWNER_ID1 || ''},${EXTRA_OWNER_IDS.join(',')}`.split(',').map(s => s.trim()).filter(Boolean);
// Zelfde staff-rol, bestelkanaal en ticketcategorie als in orders.js (met env als override)
const STAFF_ROLE_IDS = `${process.env.STAFF_ROLE_IDS || ''},1574053745938014310`.split(',').map(s => s.trim()).filter(Boolean);
const ENV_LOG_CHANNEL_ID = process.env.STAFF_LOG_CHANNEL_ID;
const PREFIX = '-'; // prefix voor staff-commando's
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
  settings: {},
};

const DEFAULTS = {
  welcomeEnabled: true,
  welcomeChannel: '1573473602240512051',
  welcomeMessage: 'Leuk dat je er bent, {user}!\nJe bent lid **#{count}** van **{server}**.',
  welcomePing: true,
  autoRole: '',
  logChannel: '',
  dmOnWarn: true,
  commandsEnabled: true,
  purgeMax: 100,
  autoTimeoutWarns: 0,
  autoTimeoutMinutes: 60,
  antiLink: false,
  antiSpam: false,
  linkWhitelist: ['tenor.com', 'giphy.com', 'discord.com', 'discordapp.com', 'discordapp.net'],
  antiPingMax: 3,
  antiPingWindow: 60,
  antiPingTimeout: 10,
};
let data = null;

function normalize() {
  data.sales ||= [];
  data.warns ||= {};
  data.logs ||= [];
  delete data.orders; // bestellingen komen nu uit het ticketsysteem (orders.js)
  data.todos ||= [];
  data.settings ||= {};
  for (const [k, v] of Object.entries(DEFAULTS)) if (data.settings[k] === undefined || data.settings[k] === null) data.settings[k] = v;
  data.settings.welcomeChannel ||= DEFAULTS.welcomeChannel;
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
  normalize();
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

// Wordt door welcome.js, automod.js en giveaway.js gebruikt
export { addLog, save as saveData, isStaff, isOwner, doAction, OWNER_IDS, TICKET_CATEGORY_ID };
export async function getSettings() {
  await load();
  return data.settings;
}

// ---------- Helpers ----------
const eur = n => `€${Number(n).toFixed(2).replace('.', ',')}`;
const total = () => data.sales.reduce((s, x) => s + x.amount, 0);
// Eigenaar = gebruikers-ID in OWNER_IDS (of een rol met zo'n ID)
const isOwner = m => !!m && (OWNER_IDS.includes(m.id) || !!m.roles?.cache?.some(r => OWNER_IDS.includes(r.id)));
const isStaff = m => !!m && (isOwner(m) || m.permissions?.has('Administrator') || m.roles?.cache.some(r => STAFF_ROLE_IDS.includes(r.id)));
const ts = d => `<t:${Math.floor(new Date(d).getTime() / 1000)}:R>`;
const parseAmount = s => { const n = parseFloat(String(s).replace(',', '.').replace('€', '')); return Number.isFinite(n) && n >= 0 ? n : null; };
const logChannelId = () => data?.settings?.logChannel || ENV_LOG_CHANNEL_ID;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Emoji per betaalmethode (opbrengst)
const METHOD_EMOJI = {
  tikkie: '<:emoji_5:1574020607492882544>',
  giveaway: '🎉',
  giftcard: '<:emoji_4:1574020327913295902>',
  paypal: '<:emoji_7:1574050707835981936>',
};
const methodEmoji = (m) => METHOD_EMOJI[String(m || '').toLowerCase().replace(/[^a-z]/g, '')] || '💳';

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
  if (logChannelId()) {
    const ch = guild.channels.cache.get(logChannelId());
    if (ch) ch.send({ embeds: [new EmbedBuilder().setColor(COLOR).setDescription(text).setTimestamp()] }).catch(() => {});
  }
}

const backRow = () => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
);

const input = (id, label, style = TextInputStyle.Short, required = true, placeholder, value) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required);
  if (placeholder) t.setPlaceholder(String(placeholder).slice(0, 100));
  if (value) t.setValue(String(value).slice(0, 1000));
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
      { name: '⚙️  Ticketsysteem', value: 'Bouw en beheer het ticketpaneel, categorieën en betaalmethodes.' },
      { name: '📦  Bestellingen', value: 'Live overzicht van bestellingen en voortgang uit het ticketsysteem.' },
      { name: '✅  To-do', value: `Takenlijst voor het team. **${openTodos}** open.` },
      { name: '💰  Opbrengst', value: 'Overzicht van de verkopen. Alleen de eigenaar kan dit aanpassen.' },
      { name: '🧩  Embed generator', value: 'Maak een embed met preview en stuur hem naar een kanaal.' },
      { name: '⌨️  Commando\'s', value: `Alle staff-commando's met prefix \`${PREFIX}\` (purge, lock, warn, ban...) en de giveaway-commando's.` },
      { name: '⚙️  Instellingen', value: 'Welkom, moderatie, kanalen en limieten.' },
      { name: '📜  Logs', value: 'De laatste acties van het team.' },
    )
    .setFooter({ text: `${rang} • Alleen zichtbaar voor staff` })
    .setTimestamp();
  const menu = new StringSelectMenuBuilder().setCustomId('st:menu').setPlaceholder('📂  Kies een onderdeel...').addOptions(
    { label: 'Leden', value: 'members', emoji: '👥', description: 'Zoeken, waarschuwen, timeout, kick, ban' },
    { label: 'Server-info', value: 'server', emoji: '🖥️', description: 'Statistieken van de server' },
    { label: 'Tickets', value: 'tickets', emoji: '🎫', description: 'Open tickets bekijken' },
    { label: 'Ticketsysteem', value: 'ticketgen', emoji: '⚙️', description: 'Ticketpaneel bouwen en beheren' },
    { label: 'Bestellingen', value: 'orders', emoji: '📦', description: 'Bestellingen en voortgang (live)' },
    { label: 'To-do', value: 'todo', emoji: '✅', description: 'Takenlijst van het team' },
    { label: 'Opbrengst', value: 'revenue', emoji: '💰', description: 'Verkopen en omzet' },
    { label: 'Embed generator', value: 'embed', emoji: '🧩', description: 'Embeds maken en versturen' },
    { label: "Commando's", value: 'commands', emoji: '⌨️', description: 'Alle staff-commando\'s' },
    { label: 'Instellingen', value: 'settings', emoji: '⚙️', description: 'Welkom, moderatie, kanalen, limieten' },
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
  const on = v => (v ? '🟢 Aan' : '🔴 Uit');
  const logCh = logChannelId();
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('⚙️ Instellingen')
    .setDescription('Pas hier de bot aan. Wijzigingen gelden direct en blijven bewaard.')
    .addFields(
      {
        name: '👋 Welkom',
        value: `Status: ${on(s.welcomeEnabled)}\nKanaal: <#${s.welcomeChannel}>\nPing nieuw lid: ${on(s.welcomePing)}\nAuto-rol: ${s.autoRole ? `<@&${s.autoRole}>` : 'Geen'}`,
        inline: true,
      },
      {
        name: '🛡️ Moderatie',
        value: `Commando's (\`${PREFIX}\`): ${on(s.commandsEnabled)}\nAnti-link: ${on(s.antiLink)}\nAnti-spam (tags): ${on(s.antiSpam)}\nDM bij warn: ${on(s.dmOnWarn)}\nAuto-timeout: ${s.autoTimeoutWarns ? `na ${s.autoTimeoutWarns} warns (${s.autoTimeoutMinutes} min)` : '🔴 Uit'}\nMax purge: ${s.purgeMax}`,
        inline: true,
      },
      {
        name: '📋 Kanalen',
        value: `Log-kanaal: ${logCh ? `<#${logCh}>` : 'Niet ingesteld'}\nBestellingen: <#${ORDERS_CHANNEL_ID}>\nTicket-categorie: ${TICKET_CATEGORY_ID ? `<#${TICKET_CATEGORY_ID}>` : 'Op naam (ticket...)'}`,
        inline: true,
      },
      { name: '💬 Welkomsttekst', value: cut(s.welcomeMessage, 400) + '\n*Variabelen: {user} {username} {server} {count}*' },
      {
        name: '🖥️ Systeem',
        value: `Staff-rollen: ${STAFF_ROLE_IDS.length ? STAFF_ROLE_IDS.map(id => `<@&${id}>`).join(' ') : 'Geen'}\nOpslag: ${UP_URL && UP_TOKEN ? 'Upstash' : 'Lokaal bestand'}`,
      },
    )
    .setFooter({ text: owner ? 'Jij (eigenaar) kunt alles aanpassen' : 'Alleen de eigenaar kan instellingen aanpassen' });

  const btn = (id, label, emoji, style) =>
    new ButtonBuilder().setCustomId(`st:${id}`).setLabel(label).setEmoji(emoji).setStyle(style).setDisabled(!owner);
  const tog = (id, label, emoji, v, staffOk = false) =>
    btn(id, label, emoji, v ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(!owner && !staffOk);
  const row1 = new ActionRowBuilder().addComponents(
    tog('set_welcome', 'Welkom', '👋', s.welcomeEnabled),
    tog('set_ping', 'Welkom-ping', '🔔', s.welcomePing),
    tog('set_dm', 'DM bij warn', '✉️', s.dmOnWarn),
    tog('set_cmds', "Commando's", '⌨️', s.commandsEnabled),
  );
  const row2 = new ActionRowBuilder().addComponents(
    btn('set_channel', 'Welkomkanaal', '📣', ButtonStyle.Primary),
    btn('set_msg', 'Welkomtekst', '✏️', ButtonStyle.Primary),
    btn('set_log', 'Log-kanaal', '📋', ButtonStyle.Primary),
    btn('set_role', 'Auto-rol', '🏷️', ButtonStyle.Primary),
    btn('set_limits', 'Limieten', '📏', ButtonStyle.Primary),
  );
  const row3 = new ActionRowBuilder().addComponents(
    tog('set_antilink', 'Anti-link', '🔗', s.antiLink, true),
    tog('set_antispam', 'Anti-spam', '📵', s.antiSpam, true),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row1, row2, row3] };
}

function commandsView() {
  return { embeds: [commandsEmbed()], components: [backRow()] };
}

function revenueView(member) {
  const owner = isOwner(member);
  const MAX = 24;
  const start = Math.max(0, data.sales.length - MAX);
  const avg = data.sales.length ? total() / data.sales.length : 0;
  const reviews = data.sales.filter(x => x.review).length;
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('💰 Opbrengst')
    .setDescription(
      `# ${eur(total())}\n` +
      `**${data.sales.length}** verkopen  •  gemiddeld **${eur(avg)}**  •  **${reviews}** reviews\n\u200b`
    );
  data.sales.slice(start).forEach((x, k) => {
    embed.addFields({
      name: cut(`${start + k + 1}  ·  ${x.item}`, 250),
      value: `💶 **${eur(x.amount)}**   ${methodEmoji(x.method)} ${x.method || '-'}${x.review ? '   ⭐ review' : ''}`,
    });
  });
  if (!data.sales.length) embed.addFields({ name: 'Nog geen verkopen', value: 'Voeg een verkoop toe met de knop hieronder.' });
  embed.setFooter({ text: `${start ? `Laatste ${MAX} van ${data.sales.length} getoond  •  ` : ''}${owner ? 'Jij (eigenaar) kunt bedragen aanpassen' : 'Alleen de eigenaar kan bedragen aanpassen'}` });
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
      const list = (data.warns[userId] ||= []);
      list.push({ reason, by: i.user.id, at: Date.now() });
      await addLog(i.guild, `⚠️ <@${i.user.id}> waarschuwde <@${userId}>: ${reason}`);
      let extra = '';
      if (data.settings.dmOnWarn && target) {
        await target.send({ embeds: [new EmbedBuilder().setColor(0xFEE75C).setTitle('⚠️ Waarschuwing')
          .setDescription(`Je hebt een waarschuwing gekregen in **${i.guild.name}**.\n\n**Reden:** ${reason}\n**Totaal:** ${list.length}`)] }).catch(() => {});
      }
      const n = data.settings.autoTimeoutWarns;
      if (n > 0 && list.length % n === 0 && target?.moderatable) {
        const min = data.settings.autoTimeoutMinutes || 60;
        const ok = await target.timeout(min * 60 * 1000, `Auto-timeout: ${list.length} warns`).then(() => true).catch(() => false);
        if (ok) {
          await addLog(i.guild, `⏳ <@${userId}> kreeg automatisch ${min} min timeout (${list.length} warns)`);
          extra = `\n⏳ Automatische timeout van ${min} minuten (${list.length} warns).`;
        }
      }
      return `✅ <@${userId}> is gewaarschuwd (totaal ${list.length}).${extra}`;
    }
    if (action === 'unban') {
      await i.guild.bans.remove(userId, reason);
      await addLog(i.guild, `♻️ <@${i.user.id}> unbande <@${userId}>: ${reason}`);
      return '✅ Ban opgeheven.';
    }
    if (!target && action !== 'ban') return '❌ Lid niet gevonden.';
    if (action === 'timeout') {
      if (!target.moderatable) return '❌ Ik kan dit lid geen timeout geven.';
      await target.timeout(minutes * 60 * 1000, reason);
      await addLog(i.guild, `⏳ <@${i.user.id}> gaf <@${userId}> ${minutes} min timeout: ${reason}`);
      return `✅ Timeout van ${minutes} minuten gegeven.`;
    }
    if (action === 'untimeout') {
      if (!target.moderatable) return '❌ Ik kan dit lid niet aanpassen.';
      await target.timeout(null, reason);
      await addLog(i.guild, `♻️ <@${i.user.id}> haalde de timeout van <@${userId}> af`);
      return '✅ Timeout opgeheven.';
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

// ---------- Staff-commando's (prefix -) ----------
// external: true  -> wordt door een ander bestand afgehandeld (alleen weergegeven in de lijst)
// prefix          -> afwijkende prefix voor die commando's (bijv. '!' voor giveaway)
const COMMANDS = [
  { cat: '🧹 Kanaal', name: 'purge', usage: 'purge <aantal> [@lid]', desc: 'Verwijdert berichten (optioneel alleen van één lid)' },
  { cat: '🧹 Kanaal', name: 'lock', usage: 'lock [reden]', desc: 'Sluit dit kanaal voor iedereen' },
  { cat: '🧹 Kanaal', name: 'unlock', usage: 'unlock', desc: 'Opent dit kanaal weer' },
  { cat: '🧹 Kanaal', name: 'slowmode', usage: 'slowmode <seconden|off>', desc: 'Zet slowmode in dit kanaal' },
  { cat: '🔨 Moderatie', name: 'warn', usage: 'warn <@lid> [reden]', desc: 'Geeft een waarschuwing' },
  { cat: '🔨 Moderatie', name: 'warns', usage: 'warns <@lid>', desc: 'Toont de waarschuwingen van een lid', alias: ['warnings'] },
  { cat: '🔨 Moderatie', name: 'clearwarns', usage: 'clearwarns <@lid>', desc: 'Wist alle waarschuwingen van een lid' },
  { cat: '🔨 Moderatie', name: 'timeout', usage: 'timeout <@lid> <minuten> [reden]', desc: 'Geeft een timeout', alias: ['mute'] },
  { cat: '🔨 Moderatie', name: 'untimeout', usage: 'untimeout <@lid>', desc: 'Haalt een timeout weg', alias: ['unmute'] },
  { cat: '🔨 Moderatie', name: 'kick', usage: 'kick <@lid> [reden]', desc: 'Kickt een lid' },
  { cat: '🔨 Moderatie', name: 'ban', usage: 'ban <@lid|id> [reden]', desc: 'Bant een lid' },
  { cat: '🔨 Moderatie', name: 'unban', usage: 'unban <id> [reden]', desc: 'Heft een ban op' },
  { cat: '👤 Leden', name: 'scope', usage: 'scope <@lid|id>', desc: 'Profiel van een lid met moderatieknoppen', alias: ['userinfo', 'whois'] },
  { cat: '👤 Leden', name: 'nick', usage: 'nick <@lid> <naam|reset>', desc: 'Verandert de bijnaam van een lid' },
  { cat: '👤 Leden', name: 'role', usage: 'role <@lid> <@rol>', desc: 'Geeft of haalt een rol (wisselt)' },
  { cat: '🛡️ Automod', name: 'anti', usage: 'anti <link|spam> <aan|uit>', desc: 'Zet anti-link of anti-spam (te vaak taggen) aan of uit. Ook: `anti status`, `anti spam limiet <aantal> <sec> [min]`, `anti whitelist <add|remove|lijst> [domein]`' },
  { cat: '🎚️ Levels', name: 'xp', external: true, usage: 'xp <add|remove|set> <@lid> <aantal>', desc: 'Past de xp van een lid aan (alleen eigenaar)' },
  { cat: '🎚️ Levels', name: 'coupon', external: true, usage: 'coupon <check|use> <code>', desc: 'Controleert een coupon of markeert hem als gebruikt' },
  { cat: '🎚️ Levels', name: 'coupon-give', external: true, usage: 'coupon give <@lid> <korting <%>|gratis <product>>', desc: 'Geeft handmatig een coupon (staff)' },
  { cat: '🎚️ Levels', name: 'boost', external: true, usage: 'boost <x> <uren>', desc: 'Start een xp-boost, bijv. `boost 2 24` (alleen eigenaar). Ook: `boost uit` en `boost status`' },
  { cat: '🎁 Giveaway', name: 'giveaway', external: true, prefix: '!', usage: 'giveaway <duur> <winnaars> <prijs>', desc: 'Start een giveaway, bijv. `!giveaway 24h 1 Gratis Small Custom Bot`' },
  { cat: '🎁 Giveaway', name: 'gend', external: true, prefix: '!', usage: 'gend <berichtId>', desc: 'Beëindigt een giveaway meteen' },
  { cat: '🎁 Giveaway', name: 'reroll', external: true, prefix: '!', usage: 'reroll <berichtId> [nummer]', desc: 'Nieuwe winnaar loten (bij meerdere winnaars: welk nummer)' },
  { cat: '🖥️ Hosting', name: 'hostingtijd', external: true, prefix: '!', usage: 'hostingtijd <@lid> <dagen>', desc: 'Geeft een klant hosting-tijd; die krijgt elke dag een DM met de resterende dagen. Ook: `+<dagen>` erbij, `stop <@lid>` en `lijst`' },
  { cat: '🧰 Overig', name: 'embed', usage: 'embed', desc: 'Opent de embed generator' },
  { cat: '🧰 Overig', name: 'say', usage: 'say <tekst>', desc: 'Laat de bot iets zeggen' },
  { cat: '🧰 Overig', name: 'ping', usage: 'ping', desc: 'Toont de ping van de bot' },
  { cat: '🧰 Overig', name: 'help', usage: 'help', desc: 'Toont deze lijst', alias: ['commands', 'cmds'] },
];

function commandsEmbed() {
  const embed = new EmbedBuilder().setColor(COLOR).setTitle("📖 Staff commando's")
    .setDescription(`Prefix: \`${PREFIX}\` (giveaway: \`!\`)  •  \`<>\` verplicht  •  \`[]\` optioneel\nAlleen voor staff. Het paneel open je met \`!staff\`.\nLeden gebruiken \`/rank\`, \`/top\`, \`/rewards\`, \`/coupons\` en \`!info\`.`);
  for (const cat of [...new Set(COMMANDS.map(c => c.cat))]) {
    embed.addFields({
      name: cat,
      value: COMMANDS.filter(c => c.cat === cat).map(c => `\`${c.prefix ?? PREFIX}${c.usage}\`\n└ ${c.desc}`).join('\n'),
    });
  }
  return embed;
}

const idOf = s => s?.match(/^<@!?(\d+)>$/)?.[1] || (/^\d{15,25}$/.test(s || '') ? s : null);
const roleIdOf = s => s?.match(/^<@&(\d+)>$/)?.[1] || (/^\d{15,25}$/.test(s || '') ? s : null);
const say = (m, text) => m.reply({ content: text, allowedMentions: { parse: [], repliedUser: false } });
const ctxOf = m => ({ guild: m.guild, member: m.member, user: m.author });
const outranks = (m, target) => isOwner(m.member) || target.roles.highest.position < m.member.roles.highest.position;
const ephemeralNote = async (ch, text) => { const r = await ch.send({ content: text, allowedMentions: { parse: [] } }).catch(() => null); if (r) setTimeout(() => r.delete().catch(() => {}), 4000); };

const HANDLERS = {
  async help(m) { return m.reply({ embeds: [commandsEmbed()], allowedMentions: { repliedUser: false } }); },
  async ping(m, a, d, client) { return say(m, `🏓 ${Math.round(client.ws.ping)} ms`); },
  async embed(m) { return m.reply({ ...embedView(m.author.id, m.channel.id), allowedMentions: { repliedUser: false } }); },

  async purge(m, args, d) {
    const max = data.settings.purgeMax || 100;
    const n = parseInt(args[0], 10);
    if (!n || n < 1 || n > max) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\` (1 t/m ${max})`);
    const uid = idOf(args[1]);
    await m.delete().catch(() => {});
    let count = 0;
    if (uid) {
      const msgs = await m.channel.messages.fetch({ limit: 100 });
      const list = [...msgs.filter(x => x.author.id === uid).values()].slice(0, n);
      if (list.length) count = (await m.channel.bulkDelete(list, true)).size;
    } else {
      count = (await m.channel.bulkDelete(n, true)).size;
    }
    await addLog(m.guild, `🧹 <@${m.author.id}> verwijderde ${count} berichten in <#${m.channel.id}>${uid ? ` van <@${uid}>` : ''}`);
    return ephemeralNote(m.channel, `🧹 ${count} berichten verwijderd.${count < n ? ' (berichten ouder dan 14 dagen kunnen niet verwijderd worden)' : ''}`);
  },
  async lock(m, args) {
    await m.channel.permissionOverwrites.edit(m.guild.roles.everyone, { SendMessages: false });
    await addLog(m.guild, `🔒 <@${m.author.id}> sloot <#${m.channel.id}>${args.length ? `: ${args.join(' ')}` : ''}`);
    return m.channel.send(`🔒 Dit kanaal is gesloten.${args.length ? `\n**Reden:** ${args.join(' ')}` : ''}`);
  },
  async unlock(m) {
    await m.channel.permissionOverwrites.edit(m.guild.roles.everyone, { SendMessages: null });
    await addLog(m.guild, `🔓 <@${m.author.id}> opende <#${m.channel.id}>`);
    return m.channel.send('🔓 Dit kanaal is weer open.');
  },
  async slowmode(m, args, d) {
    const v = (args[0] || '').toLowerCase();
    const sec = v === 'off' || v === '0' ? 0 : parseInt(v, 10);
    if (!Number.isFinite(sec) || sec < 0 || sec > 21600) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\` (0 t/m 21600 seconden)`);
    await m.channel.setRateLimitPerUser(sec);
    await addLog(m.guild, `🐌 <@${m.author.id}> zette slowmode in <#${m.channel.id}> op ${sec ? sec + 's' : 'uit'}`);
    return say(m, sec ? `🐌 Slowmode staat op **${sec}s**.` : '✅ Slowmode staat uit.');
  },

  async warn(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    return say(m, await doAction(ctxOf(m), 'warn', id, args.slice(1).join(' ') || 'Geen reden', 0));
  },
  async warns(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    const list = data.warns[id] || [];
    const embed = new EmbedBuilder().setColor(COLOR).setTitle('⚠️ Waarschuwingen')
      .setDescription(list.length
        ? `<@${id}> heeft **${list.length}** waarschuwing(en):\n\n` + list.slice(-10).map((w, n) => `**${list.length - Math.min(list.length, 10) + n + 1}.** ${cut(w.reason, 120)} • <@${w.by}> • ${ts(w.at)}`).join('\n')
        : `<@${id}> heeft geen waarschuwingen. ✅`);
    return m.reply({ embeds: [embed], allowedMentions: { parse: [], repliedUser: false } });
  },
  async clearwarns(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    const n = (data.warns[id] || []).length;
    delete data.warns[id];
    await addLog(m.guild, `🧽 <@${m.author.id}> wiste ${n} waarschuwingen van <@${id}>`);
    return say(m, `✅ ${n} waarschuwing(en) van <@${id}> gewist.`);
  },
  async timeout(m, args, d) {
    const id = idOf(args[0]); const min = parseInt(args[1], 10);
    if (!id || !min || min < 1 || min > 40320) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\` (1 t/m 40320 minuten)`);
    return say(m, await doAction(ctxOf(m), 'timeout', id, args.slice(2).join(' ') || 'Geen reden', min));
  },
  async untimeout(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    return say(m, await doAction(ctxOf(m), 'untimeout', id, 'Opgeheven door staff', 0));
  },
  async kick(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    return say(m, await doAction(ctxOf(m), 'kick', id, args.slice(1).join(' ') || 'Geen reden', 0));
  },
  async ban(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    return say(m, await doAction(ctxOf(m), 'ban', id, args.slice(1).join(' ') || 'Geen reden', 0));
  },
  async unban(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    return say(m, await doAction(ctxOf(m), 'unban', id, args.slice(1).join(' ') || 'Geen reden', 0));
  },

  async scope(m, args, d) {
    const id = idOf(args[0]); if (!id) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    const member = await m.guild.members.fetch(id).catch(() => null);
    if (!member) return say(m, '❌ Dat lid zit niet in de server.');
    return m.reply({ ...profileView(member), allowedMentions: { parse: [], repliedUser: false } });
  },
  async nick(m, args, d) {
    const id = idOf(args[0]); const name = args.slice(1).join(' ');
    if (!id || !name) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    const t = await m.guild.members.fetch(id).catch(() => null);
    if (!t) return say(m, '❌ Lid niet gevonden.');
    if (!outranks(m, t) && t.id !== m.author.id) return say(m, '❌ Je kunt geen lid met een gelijke of hogere rol aanpassen.');
    if (!t.manageable) return say(m, '❌ Ik kan de bijnaam van dit lid niet aanpassen.');
    await t.setNickname(name.toLowerCase() === 'reset' ? null : name.slice(0, 32));
    await addLog(m.guild, `🏷️ <@${m.author.id}> veranderde de bijnaam van <@${id}>`);
    return say(m, '✅ Bijnaam aangepast.');
  },
  async role(m, args, d) {
    const id = idOf(args[0]); const rid = roleIdOf(args[1]);
    if (!id || !rid) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    const t = await m.guild.members.fetch(id).catch(() => null);
    const role = m.guild.roles.cache.get(rid);
    if (!t || !role) return say(m, '❌ Lid of rol niet gevonden.');
    if (!isOwner(m.member) && role.position >= m.member.roles.highest.position) return say(m, '❌ Je kunt geen rol geven die gelijk of hoger is dan je eigen rol.');
    if (!role.editable) return say(m, '❌ Ik kan deze rol niet beheren (staat hij boven mijn rol?).');
    const has = t.roles.cache.has(rid);
    await (has ? t.roles.remove(rid) : t.roles.add(rid));
    await addLog(m.guild, `🏷️ <@${m.author.id}> ${has ? 'haalde' : 'gaf'} <@&${rid}> ${has ? 'van' : 'aan'} <@${id}>`);
    return say(m, `✅ ${has ? 'Rol weggehaald van' : 'Rol gegeven aan'} <@${id}>.`);
  },
  async anti(m, args, d) {
    const s = data.settings;
    const sub = (args[0] || '').toLowerCase();
    const val = (args[1] || '').toLowerCase();
    const state = v => (['aan', 'on', 'true', '1'].includes(v) ? true : ['uit', 'off', 'false', '0'].includes(v) ? false : null);
    const on = v => (v ? '🟢 Aan' : '🔴 Uit');
    const props = { link: ['antiLink', 'Anti-link'], spam: ['antiSpam', 'Anti-spam (tags)'] };

    if (!sub || sub === 'status') {
      const embed = new EmbedBuilder().setColor(COLOR).setTitle('🛡️ Automod')
        .addFields(
          { name: '🔗 Anti-link', value: `${on(s.antiLink)}\nToegestaan: ${s.linkWhitelist.length ? s.linkWhitelist.join(', ') : 'niets'}\nTickets zijn uitgezonderd, staff ook.`, inline: true },
          { name: '📵 Anti-spam (tags)', value: `${on(s.antiSpam)}\nBij ${s.antiPingMax} tags van de eigenaar binnen ${s.antiPingWindow}s → ${s.antiPingTimeout} min timeout.`, inline: true },
        )
        .setFooter({ text: `${PREFIX}anti link aan/uit • ${PREFIX}anti spam aan/uit` });
      return m.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
    }

    if (sub === 'whitelist') {
      const act = val; const dom = (args[2] || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
      if (act === 'lijst' || act === 'list' || !act) return say(m, `📋 Toegestane domeinen: ${s.linkWhitelist.join(', ') || 'geen'}`);
      if (!dom || !['add', 'remove'].includes(act)) return say(m, `❌ Gebruik: \`${PREFIX}anti whitelist <add|remove|lijst> [domein]\``);
      if (act === 'add' && !s.linkWhitelist.includes(dom)) s.linkWhitelist.push(dom);
      if (act === 'remove') s.linkWhitelist = s.linkWhitelist.filter(x => x !== dom);
      await addLog(m.guild, `🔗 <@${m.author.id}> ${act === 'add' ? 'staat' : 'blokkeert'} links naar ${dom} ${act === 'add' ? 'toe' : 'weer'}`);
      return say(m, `✅ Domein **${dom}** ${act === 'add' ? 'toegevoegd aan' : 'verwijderd uit'} de toegestane lijst.`);
    }

    if (sub === 'spam' && val === 'limiet') {
      const n = parseInt(args[2], 10), sec = parseInt(args[3], 10), min = args[4] ? parseInt(args[4], 10) : s.antiPingTimeout;
      if (!(n >= 2 && n <= 20) || !(sec >= 5 && sec <= 3600) || !(min >= 1 && min <= 40320))
        return say(m, `❌ Gebruik: \`${PREFIX}anti spam limiet <2-20 tags> <5-3600 sec> [timeout-min]\``);
      Object.assign(s, { antiPingMax: n, antiPingWindow: sec, antiPingTimeout: min });
      await addLog(m.guild, `📵 <@${m.author.id}> zette de anti-spam limiet op ${n} tags per ${sec}s (${min} min timeout)`);
      return say(m, `✅ Bij **${n}** tags binnen **${sec}s** volgt **${min} min** timeout.`);
    }

    if (props[sub]) {
      const v = state(val);
      if (v === null) return say(m, `❌ Gebruik: \`${PREFIX}anti ${sub} aan\` of \`${PREFIX}anti ${sub} uit\``);
      const [prop, naam] = props[sub];
      s[prop] = v;
      await addLog(m.guild, `🛡️ <@${m.author.id}> zette ${naam.toLowerCase()} ${v ? 'aan' : 'uit'}`);
      return say(m, `${v ? '🟢' : '🔴'} **${naam}** staat nu **${v ? 'aan' : 'uit'}**.`);
    }
    return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
  },
  async say(m, args, d) {
    const text = m.content.trim().slice(PREFIX.length).replace(/^\S+\s*/, '');
    if (!text) return say(m, `❌ Gebruik: \`${PREFIX}${d.usage}\``);
    await m.delete().catch(() => {});
    return m.channel.send({ content: text.slice(0, 1900), allowedMentions: { parse: [] } });
  },
};

// ---------- Registratie ----------
export default function setupStaff(client) {
  // automod (anti-link / anti-spam) start automatisch mee
  import('./automod.js').then(mod => mod.default(client)).catch(e => console.error('[staff] automod laden mislukt:', e));

  // embed generator (customIds "eg:")
  setupEmbedGen(client, { isStaff, log: async (guild, text) => { await load(); return addLog(guild, text); } });
  setupTicketGen(client, {
  isStaff,
  log: async (guild, text) => {
    await load();
    return addLog(guild, text);
  }
});
  client.on('messageCreate', async (m) => {
    if (m.author.bot || !m.guild || !m.member) return;
    const content = m.content.trim();

    if (content.toLowerCase() === '!staff') {
      if (!isStaff(m.member)) return;
      await load();
      return m.reply(mainView(m.guild, m.member));
    }

    if (!content.startsWith(PREFIX)) return;
    const args = content.slice(PREFIX.length).split(/\s+/);
    const name = (args.shift() || '').toLowerCase();
    const def = COMMANDS.find(c => c.name === name || c.alias?.includes(name));
    if (!def || !isStaff(m.member)) return;
    if (def.external) return; // wordt door levels.js / giveaway.js afgehandeld
    await load();
    if (!data.settings.commandsEnabled && !isOwner(m.member)) return say(m, '⛔ Staff-commando\'s staan uit (Instellingen).');
    try {
      await HANDLERS[def.name](m, args, def, client);
      await save();
    } catch (e) {
      console.error('[staff] commando', def.name, e);
      say(m, `❌ Mislukt: ${e.message}`).catch(() => {});
    }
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
        if (v === 'ticketgen') {
          await laadCfg();
          return i.update(ticketView(i.guild));
        }
        if (v === 'orders') { await i.deferUpdate(); return i.editReply(await ordersView(i.guild)); }
        if (v === 'todo') return i.update(todoView());
        if (v === 'revenue') return i.update(revenueView(i.member));
        if (v === 'embed') return i.update(embedView(i.user.id, i.channelId));
        if (v === 'commands') return i.update(commandsView());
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
        if (key.startsWith('set_')) {
          if (!isOwner(i.member) && key !== 'set_antilink' && key !== 'set_antispam') return ownerOnly();
          const s = data.settings;
          const toggles = {
            set_welcome: ['welcomeEnabled', 'welkomstbericht'],
            set_ping: ['welcomePing', 'ping bij welkom'],
            set_dm: ['dmOnWarn', 'DM bij warn'],
            set_cmds: ['commandsEnabled', "staff-commando's"],
            set_antilink: ['antiLink', 'anti-link'],
            set_antispam: ['antiSpam', 'anti-spam (tags)'],
          };
          if (toggles[key]) {
            const [prop, naam] = toggles[key];
            s[prop] = !s[prop];
            await addLog(i.guild, `⚙️ <@${i.user.id}> zette ${naam} ${s[prop] ? 'aan' : 'uit'}`);
            return i.update(settingsView(i.guild, i.member));
          }
          if (key === 'set_channel') return i.showModal(new ModalBuilder().setCustomId('st:m_set_channel').setTitle('Welkomstkanaal').addComponents(
            input('channel', 'Kanaal-ID', TextInputStyle.Short, true, s.welcomeChannel, s.welcomeChannel)));
          if (key === 'set_msg') return i.showModal(new ModalBuilder().setCustomId('st:m_set_msg').setTitle('Welkomsttekst').addComponents(
            input('msg', 'Tekst ({user} {username} {server} {count})', TextInputStyle.Paragraph, true, 'Leuk dat je er bent, {user}!', s.welcomeMessage)));
          if (key === 'set_log') return i.showModal(new ModalBuilder().setCustomId('st:m_set_log').setTitle('Log-kanaal').addComponents(
            input('channel', 'Kanaal-ID (leeg = standaard/uit)', TextInputStyle.Short, false, '1234567890', s.logChannel)));
          if (key === 'set_role') return i.showModal(new ModalBuilder().setCustomId('st:m_set_role').setTitle('Auto-rol bij joinen').addComponents(
            input('role', 'Rol-ID (leeg = uit)', TextInputStyle.Short, false, '1234567890', s.autoRole)));
          if (key === 'set_limits') return i.showModal(new ModalBuilder().setCustomId('st:m_set_limits').setTitle('Limieten').addComponents(
            input('purge', 'Max berichten per -purge (1-100)', TextInputStyle.Short, true, '100', s.purgeMax),
            input('warns', 'Auto-timeout na X warns (0 = uit)', TextInputStyle.Short, true, '3', s.autoTimeoutWarns),
            input('minutes', 'Duur auto-timeout in minuten', TextInputStyle.Short, true, '60', s.autoTimeoutMinutes)));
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
        if (key.startsWith('m_set_')) {
          if (!isOwner(i.member)) return ownerOnly();
          const s = data.settings;
          const raw = (id) => (i.fields.getTextInputValue(id) || '').trim().replace(/[<#@&>]/g, '');
          const bad = (t) => i.reply({ content: `❌ ${t}`, ephemeral: true });
          if (key === 'm_set_channel' || key === 'm_set_log') {
            const id = raw('channel');
            if (!id && key === 'm_set_log') {
              s.logChannel = '';
              await addLog(i.guild, `📋 <@${i.user.id}> zette het log-kanaal terug naar standaard`);
              return i.update(settingsView(i.guild, i.member));
            }
            const ch = i.guild.channels.cache.get(id);
            if (!ch || !ch.isTextBased()) return bad('Dat is geen geldig tekstkanaal in deze server.');
            if (key === 'm_set_channel') s.welcomeChannel = id; else s.logChannel = id;
            await addLog(i.guild, `📣 <@${i.user.id}> zette het ${key === 'm_set_channel' ? 'welkomstkanaal' : 'log-kanaal'} op <#${id}>`);
            return i.update(settingsView(i.guild, i.member));
          }
          if (key === 'm_set_msg') {
            const msg = i.fields.getTextInputValue('msg').trim();
            if (!msg) return bad('De tekst mag niet leeg zijn.');
            s.welcomeMessage = msg.slice(0, 1000);
            await addLog(i.guild, `✏️ <@${i.user.id}> paste de welkomsttekst aan`);
            return i.update(settingsView(i.guild, i.member));
          }
          if (key === 'm_set_role') {
            const id = raw('role');
            if (id && !i.guild.roles.cache.has(id)) return bad('Die rol bestaat niet in deze server.');
            s.autoRole = id;
            await addLog(i.guild, `🏷️ <@${i.user.id}> zette de auto-rol ${id ? `op <@&${id}>` : 'uit'}`);
            return i.update(settingsView(i.guild, i.member));
          }
          if (key === 'm_set_limits') {
            const purge = parseInt(i.fields.getTextInputValue('purge'), 10);
            const warns = parseInt(i.fields.getTextInputValue('warns'), 10);
            const minutes = parseInt(i.fields.getTextInputValue('minutes'), 10);
            if (!(purge >= 1 && purge <= 100)) return bad('Purge-limiet: kies 1 t/m 100.');
            if (!(warns >= 0 && warns <= 20)) return bad('Auto-timeout: kies 0 t/m 20 warns.');
            if (!(minutes >= 1 && minutes <= 40320)) return bad('Duur: kies 1 t/m 40320 minuten.');
            Object.assign(s, { purgeMax: purge, autoTimeoutWarns: warns, autoTimeoutMinutes: minutes });
            await addLog(i.guild, `📏 <@${i.user.id}> paste de limieten aan (purge ${purge}, auto-timeout ${warns ? `na ${warns} warns` : 'uit'})`);
            return i.update(settingsView(i.guild, i.member));
          }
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
