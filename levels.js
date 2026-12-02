// levels.js — Level-systeem voor TS SERVICES (discord.js v14)
// Gebruik (in je ai-vragenbot.js):  import setupLevels from './levels.js';  setupLevels(client);
//
// Leden (slash-commando's, worden automatisch aangemaakt als de bot opstart):
//   /rank [lid]   level, xp en voortgang
//   /top          top 10
//   /rewards      alle beloningen
//   /coupons      je coupons en codes (alleen jij ziet dit)
//   !info         uitleg over het level-systeem
// Staff (prefix -):
//   -coupon check <code>                      status van een coupon
//   -coupon use <code>                        markeer als gebruikt (bij het afrekenen)
// Eigenaar:
//   -xp add|remove|set <@lid> <aantal>        xp aanpassen
//   -boost <x> <uren> | -boost uit            xp-boost starten of stoppen (-boost status = staff)
//   -coupon give <@lid> korting <procent>     handmatig korting geven
//   -coupon give <@lid> gratis <product>      handmatig iets gratis geven
//
// Environment variables (optioneel):
//   LEVEL_CHANNEL_ID            -> kanaal voor level-up berichten (standaard: 1577436132629676062)
//   LEVEL_IGNORE_CHANNEL_IDS    -> kanaal-ID's zonder xp, gescheiden door komma's
//   UPSTASH_URL / UPSTASH_TOKEN -> bewaart data na herstart (zelfde als staff.js)

import { EmbedBuilder, SlashCommandBuilder } from 'discord.js';
import fs from 'fs';
import { isStaff, isOwner, TICKET_CATEGORY_ID, addLog, getSettings } from './staff.js';

const COLOR = 0x00BFFF;

// ---------- Instellingen (hier aanpassen) ----------
const XP_MIN = 15;              // xp per bericht (willekeurig tussen min en max)
const XP_MAX = 25;
const COOLDOWN = 60 * 1000;     // 1x per minuut xp
const MIN_LEN = 4;              // minimale lengte van een bericht (zonder links/tags)
const DAILY_BONUS = 30;         // extra xp bij je eerste bericht van de dag
const STREAK_STEP = 10;         // extra xp per dag streak
const STREAK_MAX = 7;           // streak-bonus groeit tot zoveel dagen
const COUPON_DAYS = 60;         // coupon verloopt na zoveel dagen (0 = nooit)

// Beloningen: type 'discount' = korting in %, type 'free' = gratis product
const REWARDS = [
  { level: 5, type: 'discount', percent: 5 },
  { level: 10, type: 'discount', percent: 10 },
  { level: 15, type: 'discount', percent: 15 },
  { level: 25, type: 'free', item: 'Custom pfp' },
  { level: 35, type: 'discount', percent: 20 },
  { level: 50, type: 'free', item: 'Custom animated banner' },
];

// ---------- Opslag ----------
const LEVEL_CHANNEL_ID = process.env.LEVEL_CHANNEL_ID || '1577436132629676062';
const IGNORE_CHANNELS = (process.env.LEVEL_IGNORE_CHANNEL_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
const UP_URL = process.env.UPSTASH_URL;
const UP_TOKEN = process.env.UPSTASH_TOKEN;
const KEY = 'ts:levels';
const FILE = './levels-data.json';

let data = null;
let dirty = false;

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
      if (j.result) { data = JSON.parse(j.result); data.users ||= {}; return; }
    } else if (fs.existsSync(FILE)) {
      data = JSON.parse(fs.readFileSync(FILE, 'utf8')); data.users ||= {}; return;
    }
  } catch (e) { console.error('[levels] laden mislukt:', e.message); }
  data = { users: {} };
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
  } catch (e) { console.error('[levels] opslaan mislukt:', e.message); }
}

// ---------- Level-berekening ----------
const need = l => 5 * l * l + 50 * l + 100; // xp om van level l naar l+1 te gaan
function levelInfo(xp) {
  let level = 0, rest = xp;
  while (rest >= need(level)) { rest -= need(level); level++; }
  return { level, cur: rest, need: need(level) };
}

// ---------- Helpers ----------
const bar = (cur, max, len = 12) => {
  const f = Math.max(0, Math.min(len, Math.round((cur / max) * len)));
  return '▰'.repeat(f) + '▱'.repeat(len - f);
};
const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const idOf = s => s?.match(/^<@!?(\d+)>$/)?.[1] || (/^\d{15,25}$/.test(s || '') ? s : null);
const msgEmbed = text => new EmbedBuilder().setColor(COLOR).setDescription(text);
const say = (m, text) => m.reply({ embeds: [msgEmbed(text)], allowedMentions: { parse: [], repliedUser: false } });
const getUser = id => (data.users[id] ||= { xp: 0, msgs: 0, lastAt: 0, lastMsg: '', coupons: [] });
const label = c => (c.type === 'discount' ? `${c.percent}% korting` : `Gratis: ${c.item}`);
const isExpired = c => COUPON_DAYS > 0 && Date.now() - c.at > COUPON_DAYS * 86400000;
const expiresAt = c => (COUPON_DAYS > 0 ? `<t:${Math.floor((c.at + COUPON_DAYS * 86400000) / 1000)}:D>` : 'nooit');
const active = u => u.coupons.filter(c => !c.used && !isExpired(c));

// Datum in Nederland (YYYY-MM-DD) voor de dagelijkse bonus
const dayStr = (t = Date.now()) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
const prevDay = d => new Date(new Date(d + 'T12:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
const streakNow = u => (u.lastDay === dayStr() || u.lastDay === prevDay(dayStr()) ? (u.streak || 0) : 0);

// Xp-boost
const boostMult = () => (data?.boost && Date.now() < data.boost.until ? data.boost.mult : 1);

// Logs naar het staff-logkanaal en het Logs-onderdeel van !staff
async function log(guild, text) {
  try { await getSettings(); await addLog(guild, text); }
  catch (e) { console.error('[levels] log mislukt:', e.message); }
}

async function levelChannel(guild, fallback = null) {
  return (LEVEL_CHANNEL_ID && await guild.channels.fetch(LEVEL_CHANNEL_ID).catch(() => null)) || fallback;
}

async function endBoost(client, byId = null) {
  const b = data.boost;
  if (!b) return;
  delete data.boost;
  await save(); dirty = false;
  const guild = client.guilds.cache.get(b.guildId);
  if (!guild) return;
  const ch = await levelChannel(guild);
  if (ch) await ch.send({ embeds: [msgEmbed(`🚀 De xp-boost **x${b.mult}** is afgelopen. Bedankt voor het chatten!`)] }).catch(() => {});
  await log(guild, byId ? `🚀 <@${byId}> stopte de xp-boost (x${b.mult})` : `🚀 De xp-boost x${b.mult} is afgelopen`);
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let code = 'TS-';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!findCoupon(code)) return code;
  }
}

function findCoupon(code) {
  code = String(code || '').toUpperCase();
  for (const [uid, u] of Object.entries(data.users)) {
    const c = u.coupons.find(x => x.code === code);
    if (c) return { uid, u, c };
  }
  return null;
}

function newCoupon(u, fields) {
  const c = { code: makeCode(), used: false, at: Date.now(), ...fields };
  u.coupons.push(c);
  return c;
}

function grantRewards(u, from, to) {
  const got = [];
  for (const r of REWARDS) {
    if (r.level > from && r.level <= to) {
      got.push(newCoupon(u, { type: r.type, percent: r.percent, item: r.item, level: r.level }));
    }
  }
  return got;
}

function ranking() {
  return Object.entries(data.users).filter(([, u]) => u.xp > 0).sort((a, b) => b[1].xp - a[1].xp);
}

function couponsEmbed(coupons, titel) {
  return new EmbedBuilder().setColor(COLOR).setTitle(titel)
    .setDescription(
      coupons.map(c => `🎟️ **${label(c)}**\nCode: \`${c.code}\`\nGeldig tot: ${expiresAt(c)}`).join('\n\n') +
      '\n\nOpen een ticket bij **TS SERVICES** en geef de code door aan het team. Elke code werkt maar één keer.'
    );
}

async function dmCoupons(user, coupons, titel) {
  return user.send({ embeds: [couponsEmbed(coupons, titel)] }).then(() => true).catch(() => false);
}

async function announce(m, member, from, to, got) {
  const ch = await levelChannel(m.guild, m.channel);
  let dmOk = true;
  if (got.length) dmOk = await dmCoupons(m.author, got, '🎁 Je hebt een beloning verdiend!');
  let text = `<@${m.author.id}> is nu **level ${to}**! 🎉`;
  if (got.length) {
    text += `\n\n🎁 **Beloning:** ${got.map(label).join(', ')}`;
    text += dmOk ? '\n📬 Je code staat in je DM.' : '\n⚠️ DM mislukt. Bekijk je code met `/coupons`.';
  }
  const embed = new EmbedBuilder().setColor(COLOR)
    .setAuthor({ name: 'Level up!', iconURL: m.author.displayAvatarURL() })
    .setThumbnail(m.author.displayAvatarURL())
    .setDescription(text);
  return ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
}

// ---------- Level-up verwerken ----------
async function applyXp(m, userId, newXp) {
  const u = getUser(userId);
  const before = levelInfo(u.xp).level;
  u.xp = Math.max(0, newXp);
  const after = levelInfo(u.xp).level;
  dirty = true;
  return { u, before, after };
}

// ---------- Commando's ----------
function rankEmbed(member, pos) {
  const u = getUser(member.id);
  const info = levelInfo(u.xp);
  const next = REWARDS.find(r => r.level > info.level);
  const embed = new EmbedBuilder().setColor(COLOR)
    .setAuthor({ name: member.displayName, iconURL: member.displayAvatarURL() })
    .setTitle(`Level ${info.level}`)
    .setDescription(`${bar(info.cur, info.need)}\n**${info.cur}** / **${info.need}** xp tot level ${info.level + 1}`)
    .addFields(
      { name: '🏆 Positie', value: pos > 0 ? `#${pos}` : 'Nog niet in de ranglijst', inline: true },
      { name: '✨ Totaal xp', value: String(u.xp), inline: true },
      { name: '💬 Berichten', value: String(u.msgs), inline: true },
      { name: '🎟️ Actieve coupons', value: String(active(u).length), inline: true },
      { name: '🎁 Volgende beloning', value: next ? `Level ${next.level}: ${label(next)}` : 'Alles behaald! 👑', inline: true },
    );
  const st = streakNow(u);
  if (st) embed.addFields({ name: '🔥 Streak', value: `${st} ${st === 1 ? 'dag' : 'dagen'}`, inline: true });
  if (boostMult() > 1) embed.addFields({ name: '🚀 Xp-boost', value: `x${boostMult()} tot <t:${Math.floor(data.boost.until / 1000)}:t>`, inline: true });
  return embed;
}

function topEmbed() {
  const list = ranking().slice(0, 10);
  const medals = ['🥇', '🥈', '🥉'];
  return new EmbedBuilder().setColor(COLOR).setTitle('🏆 Top 10')
    .setDescription(list.length
      ? list.map(([id, u], n) => `${medals[n] || `**${n + 1}.**`} <@${id}> • level **${levelInfo(u.xp).level}** • ${u.xp} xp`).join('\n')
      : 'Nog niemand in de ranglijst.');
}

function rewardsEmbed(userId) {
  const lvl = levelInfo(getUser(userId).xp).level;
  return new EmbedBuilder().setColor(COLOR).setTitle('🎁 Beloningen')
    .setDescription(
      REWARDS.map(r => `${lvl >= r.level ? '✅' : '🔒'} **Level ${r.level}** • ${label(r)}`).join('\n') +
      `\n\nJe krijgt een code in je DM zodra je het level haalt. Je codes zie je altijd met \`/coupons\`. Open daarna een ticket en geef de code door.${COUPON_DAYS ? `\nCoupons zijn ${COUPON_DAYS} dagen geldig.` : ''}`
    );
}

function infoEmbed() {
  const mins = Math.round(COOLDOWN / 1000);
  return new EmbedBuilder().setColor(COLOR)
    .setTitle('📈 Level-systeem')
    .setDescription('Chat in de server, verdien xp en haal levels. Op bepaalde levels krijg je een **beloning**!\n\u200b')
    .addFields(
      {
        name: '✨ Xp verdienen',
        value: `Elk bericht geeft **${XP_MIN} tot ${XP_MAX} xp**, maximaal 1 keer per ${mins >= 60 ? `${Math.round(mins / 60)} minuut` : `${mins} seconden`}.\nGeen xp voor korte berichten (minder dan ${MIN_LEN} tekens), herhaalde berichten, commando's en berichten in tickets.`,
      },
      {
        name: '🎁 Beloningen',
        value: REWARDS.map(r => `**Level ${r.level}** • ${label(r)}`).join('\n'),
      },
      {
        name: '🎟️ Hoe gebruik je een beloning?',
        value: `Zodra je het level haalt, krijg je een **unieke code** in je DM. Open een **ticket** en geef de code door aan het team. Elke code werkt **1 keer**${COUPON_DAYS ? ` en is **${COUPON_DAYS} dagen** geldig` : ''}.`,
      },
      {
        name: '🔥 Dagelijkse bonus',
        value: `Je eerste bericht van de dag geeft extra xp: **${DAILY_BONUS} xp**. Chat meerdere dagen achter elkaar en de bonus groeit met **${STREAK_STEP} xp** per dag, tot **${DAILY_BONUS + (STREAK_MAX - 1) * STREAK_STEP} xp** na ${STREAK_MAX} dagen. Mis je een dag, dan begin je weer bij dag 1.\nSoms is er een **xp-boost** (bijvoorbeeld x2), dan krijg je tijdelijk extra xp!`,
      },
      {
        name: '⌨️ Commando\'s',
        value: '`/rank` • je level en voortgang\n`/top` • de top 10\n`/rewards` • alle beloningen\n`/coupons` • je codes (alleen jij ziet ze)',
      },
    );
}

// ---------- Slash-commando's voor leden ----------
const SLASH = [
  new SlashCommandBuilder().setName('rank').setDescription('Bekijk je level en xp, of die van een ander lid')
    .addUserOption(o => o.setName('lid').setDescription('Van wie wil je het level zien?')),
  new SlashCommandBuilder().setName('top').setDescription('De top 10 met de hoogste levels'),
  new SlashCommandBuilder().setName('rewards').setDescription('Alle beloningen en welke je al hebt gehaald'),
  new SlashCommandBuilder().setName('coupons').setDescription('Bekijk je coupons en codes (alleen jij ziet dit)'),
].map(c => c.toJSON());
const SLASH_NAMES = SLASH.map(c => c.name);

async function handleSlash(i) {
  if (!i.guild) return i.reply({ embeds: [msgEmbed('❌ Dit werkt alleen in de server.')], ephemeral: true });
  await load();
  const noMentions = { parse: [] };

  if (i.commandName === 'rank') {
    const user = i.options.getUser('lid') || i.user;
    if (user.bot) return i.reply({ embeds: [msgEmbed('❌ Bots hebben geen level.')], ephemeral: true });
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (!member) return i.reply({ embeds: [msgEmbed('❌ Lid niet gevonden.')], ephemeral: true });
    const pos = ranking().findIndex(([uid]) => uid === user.id) + 1;
    return i.reply({ embeds: [rankEmbed(member, pos)], allowedMentions: noMentions });
  }
  if (i.commandName === 'top') return i.reply({ embeds: [topEmbed()], allowedMentions: noMentions });
  if (i.commandName === 'rewards') return i.reply({ embeds: [rewardsEmbed(i.user.id)] });
  if (i.commandName === 'coupons') {
    const list = active(getUser(i.user.id));
    if (!list.length) return i.reply({ embeds: [msgEmbed('🎟️ Je hebt geen actieve coupons. Blijf chatten om levels te halen!')], ephemeral: true });
    return i.reply({ embeds: [couponsEmbed(list, '🎟️ Jouw coupons')], ephemeral: true });
  }
}

async function staffCommand(m, name, args) {
  // -xp <add|remove|set> <@lid> <aantal>   (eigenaar)
  if (name === 'xp') {
    if (!isOwner(m.member)) return say(m, '❌ Alleen de eigenaar kan dit.');
    const act = (args[0] || '').toLowerCase();
    const id = idOf(args[1]);
    const n = parseInt(args[2], 10);
    if (!['add', 'remove', 'set'].includes(act) || !id || !Number.isFinite(n) || n < 0)
      return say(m, '❌ Gebruik: `-xp <add|remove|set> <@lid> <aantal>`');
    const cur = getUser(id).xp;
    const target = act === 'add' ? cur + n : act === 'remove' ? cur - n : n;
    const { u, before, after } = await applyXp(m, id, target);
    let extra = '';
    if (after > before) {
      const got = grantRewards(u, before, after);
      if (got.length) {
        const user = await m.client.users.fetch(id).catch(() => null);
        const ok = user ? await dmCoupons(user, got, '🎁 Je hebt een beloning verdiend!') : false;
        extra = `\n🎁 ${got.length} beloning(en) uitgedeeld${ok ? '' : ' (DM mislukt, lid kan `/coupons` gebruiken)'}.`;
      }
    }
    await save(); dirty = false;
    await log(m.guild, `🎚️ <@${m.author.id}> paste de xp van <@${id}> aan (${act} ${n}) → ${u.xp} xp, level ${after}`);
    return say(m, `✅ <@${id}> heeft nu **${u.xp}** xp (level ${after}).${extra}`);
  }

  // -boost <x> <uren> | -boost uit | -boost status
  if (name === 'boost') {
    const sub = (args[0] || '').toLowerCase();
    if (!sub || sub === 'status') {
      const b = data.boost && Date.now() < data.boost.until ? data.boost : null;
      return say(m, b
        ? `🚀 Xp-boost **x${b.mult}** actief tot <t:${Math.floor(b.until / 1000)}:f> (<t:${Math.floor(b.until / 1000)}:R>).`
        : '🚀 Er is geen xp-boost actief.\nStart er een met `-boost <vermenigvuldiger> <uren>`, bijvoorbeeld `-boost 2 24`.');
    }
    if (!isOwner(m.member)) return say(m, '❌ Alleen de eigenaar kan dit.');
    if (['uit', 'stop', 'off'].includes(sub)) {
      if (!data.boost) return say(m, 'Er is geen xp-boost actief.');
      await endBoost(m.client, m.author.id);
      return say(m, '✅ De xp-boost is gestopt.');
    }
    const mult = parseFloat(args[0].replace(',', '.'));
    const hours = parseFloat((args[1] || '').replace(',', '.'));
    if (!(mult >= 1.1 && mult <= 10) || !(hours >= 0.25 && hours <= 168))
      return say(m, '❌ Gebruik: `-boost <1.1 t/m 10> <0.25 t/m 168 uur>`, bijvoorbeeld `-boost 2 24`.');
    data.boost = { mult, until: Date.now() + hours * 3600000, by: m.author.id, guildId: m.guild.id };
    await save(); dirty = false;
    const t = Math.floor(data.boost.until / 1000);
    const ch = await levelChannel(m.guild, m.channel);
    if (ch) {
      await ch.send({
        embeds: [new EmbedBuilder().setColor(COLOR).setTitle('🚀 Xp-boost gestart!')
          .setDescription(`Iedereen krijgt nu **x${mult} xp** op elk bericht!\nLoopt tot <t:${t}:f> (<t:${t}:R>).\n\nChat mee en haal sneller je beloningen. 🎁`)],
      }).catch(() => {});
    }
    await log(m.guild, `🚀 <@${m.author.id}> startte een xp-boost x${mult} voor ${hours} uur`);
    return say(m, `✅ Xp-boost **x${mult}** gestart tot <t:${t}:f>.`);
  }

  // -coupon <check|use|give> ...
  if (name === 'coupon') {
    const act = (args[0] || '').toLowerCase();

    if (act === 'check' || act === 'use') {
      if (!isStaff(m.member)) return;
      const found = findCoupon(args[1]);
      if (!found) return say(m, '❌ Die code bestaat niet.');
      const { uid, c } = found;
      const status = c.used ? '❌ Al gebruikt' : isExpired(c) ? '⌛ Verlopen' : '✅ Geldig';
      if (act === 'use') {
        if (c.used || isExpired(c)) return say(m, `❌ Deze coupon kan niet meer gebruikt worden (${status}).`);
        c.used = true; c.usedBy = m.author.id; c.usedAt = Date.now();
        await save(); dirty = false;
        await log(m.guild, `🎟️ <@${m.author.id}> gebruikte coupon ${c.code} (${label(c)}) van <@${uid}>`);
        return say(m, `✅ Coupon \`${c.code}\` (**${label(c)}**) van <@${uid}> is gebruikt.`);
      }
      const embed = new EmbedBuilder().setColor(COLOR).setTitle(`🎟️ ${c.code}`)
        .addFields(
          { name: 'Beloning', value: label(c), inline: true },
          { name: 'Status', value: status, inline: true },
          { name: 'Van', value: `<@${uid}>`, inline: true },
          { name: 'Gekregen', value: `<t:${Math.floor(c.at / 1000)}:R>`, inline: true },
          { name: 'Geldig tot', value: expiresAt(c), inline: true },
        );
      return m.reply({ embeds: [embed], allowedMentions: { parse: [], repliedUser: false } });
    }

    if (act === 'give') {
      if (!isOwner(m.member)) return say(m, '❌ Alleen de eigenaar kan dit.');
      const id = idOf(args[1]);
      const kind = (args[2] || '').toLowerCase();
      if (!id || !['korting', 'gratis'].includes(kind))
        return say(m, '❌ Gebruik: `-coupon give <@lid> korting <procent>` of `-coupon give <@lid> gratis <product>`');
      let fields;
      if (kind === 'korting') {
        const p = parseInt(args[3], 10);
        if (!(p >= 1 && p <= 100)) return say(m, '❌ Kies een percentage van 1 t/m 100.');
        fields = { type: 'discount', percent: p };
      } else {
        const item = args.slice(3).join(' ');
        if (!item) return say(m, '❌ Geef ook het product op.');
        fields = { type: 'free', item: item.slice(0, 80) };
      }
      const c = newCoupon(getUser(id), fields);
      const user = await m.client.users.fetch(id).catch(() => null);
      const ok = user ? await dmCoupons(user, [c], '🎁 Je hebt een coupon gekregen!') : false;
      await save(); dirty = false;
      await log(m.guild, `🎁 <@${m.author.id}> gaf <@${id}> een coupon: ${label(c)} (${c.code})`);
      return say(m, `✅ Coupon \`${c.code}\` (**${label(c)}**) gegeven aan <@${id}>.${ok ? '' : ' (DM mislukt, lid kan `/coupons` gebruiken)'}`);
    }

    return say(m, '❌ Gebruik: `-coupon <check|use> <code>` of `-coupon give <@lid> ...`');
  }
}

// ---------- Registratie ----------
export default function setupLevels(client) {
  // Niet bij elk bericht opslaan, maar om de 15 seconden als er iets veranderd is
  setInterval(async () => {
    if (!data) return;
    if (data.boost && Date.now() >= data.boost.until) await endBoost(client);
    if (dirty) { dirty = false; await save(); }
  }, 15000);

  // Slash-commando's aanmaken in elke server (instant). Overschrijft geen andere commando's.
  client.once('clientReady', async () => {
    await load(); // zodat een lopende boost ook na een herstart netjes eindigt
    for (const guild of client.guilds.cache.values()) {
      for (const cmd of SLASH) {
        await guild.commands.create(cmd).catch(e => console.error('[levels] slash-commando maken mislukt:', e.message));
      }
    }
    console.log('[levels] slash-commando\'s klaar: /' + SLASH_NAMES.join(', /'));
  });

  client.on('interactionCreate', async (i) => {
    if (!i.isChatInputCommand() || !SLASH_NAMES.includes(i.commandName)) return;
    try {
      await handleSlash(i);
    } catch (e) {
      console.error('[levels] slash', e);
      if (!i.replied && !i.deferred) i.reply({ embeds: [msgEmbed('❌ Er ging iets mis.')], ephemeral: true }).catch(() => {});
    }
  });

  client.on('messageCreate', async (m) => {
    try {
      if (m.author.bot || !m.guild || !m.member) return;
      const content = m.content.trim();
      if (!content) return;
      await load();

      // !info: uitleg voor leden
      if (content.toLowerCase() === '!info') {
        return m.reply({ embeds: [infoEmbed()], allowedMentions: { parse: [], repliedUser: false } });
      }

      // Commando's van andere modules (!) geven geen xp
      if (content.startsWith('!')) return;

      // Staff-commando's (-)
      if (content.startsWith('-')) {
        const [cmd, ...args] = content.slice(1).split(/\s+/);
        const name = (cmd || '').toLowerCase();
        if ((name === 'xp' || name === 'coupon' || name === 'boost') && isStaff(m.member)) await staffCommand(m, name, args);
        return;
      }

      // Geen xp in tickets of genegeerde kanalen
      if (IGNORE_CHANNELS.includes(m.channelId)) return;
      if (TICKET_CATEGORY_ID && m.channel.parentId === TICKET_CATEGORY_ID) return;

      // Links, tags en emoji's tellen niet mee voor de lengte
      const clean = content.replace(/<a?:\w+:\d+>|<[@#][!&]?\d+>|https?:\/\/\S+/g, '').trim();
      if (clean.length < MIN_LEN) return;

      const u = getUser(m.author.id);
      const now = Date.now();
      if (now - u.lastAt < COOLDOWN) return;
      if (clean.toLowerCase() === u.lastMsg) return; // zelfde bericht herhalen = geen xp
      u.lastAt = now;
      u.lastMsg = clean.toLowerCase();
      u.msgs++;

      // Dagelijkse bonus + streak (eerste xp-bericht van de dag)
      const today = dayStr();
      let bonus = 0, streak = u.streak || 0;
      if (u.lastDay !== today) {
        streak = u.lastDay === prevDay(today) ? streak + 1 : 1;
        u.lastDay = today;
        u.streak = streak;
        bonus = DAILY_BONUS + Math.min(streak - 1, STREAK_MAX - 1) * STREAK_STEP;
      }

      const gain = Math.round(rand(XP_MIN, XP_MAX) * boostMult());
      const { before, after } = await applyXp(m, m.author.id, u.xp + gain + bonus);

      if (bonus) {
        m.reply({
          embeds: [msgEmbed(`🔥 Dagelijkse bonus **+${bonus} xp** • streak: **${streak} ${streak === 1 ? 'dag' : 'dagen'}**`)],
          allowedMentions: { parse: [], repliedUser: false },
        }).then(r => setTimeout(() => r.delete().catch(() => {}), 10000)).catch(() => {});
      }

      if (after > before) {
        const got = grantRewards(u, before, after);
        await announce(m, m.member, before, after, got);
        if (got.length) await log(m.guild, `🎁 <@${m.author.id}> haalde level ${after} en kreeg: ${got.map(c => `${label(c)} (${c.code})`).join(', ')}`);
        await save(); dirty = false;
      }
    } catch (e) {
      console.error('[levels]', e);
    }
  });
}
