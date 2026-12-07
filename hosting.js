// hosting.js — Hosting-tijd voor klanten (discord.js v14)
// Gebruik in je index:  import setupHosting from './hosting.js';  setupHosting(client);
//
// Commando's (alleen staff / eigenaar):
//   !hostingtijd @lid 30 dagen     -> zet de hosting-tijd op 30 dagen (vervangt de oude tijd)
//   !hostingtijd @lid +10 dagen    -> telt 10 dagen op bij de resterende tijd
//   !hostingtijd stop @lid         -> stopt de dagelijkse berichten
//   !hostingtijd lijst             -> toont alle lopende hosting-tijden
//
// De klant krijgt direct een DM en daarna elke 24 uur een DM met de resterende dagen,
// met een knop "Meer kopen" die naar jouw profiel/PM gaat.
//
// Environment variables (Render):
//   OWNER_ID / OWNER_ID1        -> de eerste eigenaar is degene naar wie de knop verwijst
//   UPSTASH_URL / UPSTASH_TOKEN -> bewaart data na herstart (anders een lokaal bestand)

import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
} from 'discord.js';
import fs from 'fs';
import { isStaff, OWNER_IDS } from './staff.js';

const COLOR = 0x00BFFF;
const WARN_COLOR = 0xFEE75C;   // laatste dagen
const DANGER_COLOR = 0xED4245; // verlopen
const DAG = 24 * 60 * 60 * 1000;
const CHECK_MS = 5 * 60 * 1000;
const MAX_DAGEN = 3650;
const WARN_BIJ = 3; // vanaf zoveel dagen over wordt het bericht geel

const CMD = '!hostingtijd';
const KANAAL_ID = '1573341802432303155'; // hosting-berichten komen ook in dit kanaal ('' = uit)
const KEY = 'ts:hosting';
const FILE = './hosting-data.json';
const UP_URL = process.env.UPSTASH_URL;
const UP_TOKEN = process.env.UPSTASH_TOKEN;

// ---------- Opslag ----------
// data: { [userId]: { guildId, endsAt, startedAt, totalDays, nextAt, by } }
let data = null;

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
      if (j.result) { data = JSON.parse(j.result); return; }
    } else if (fs.existsSync(FILE)) {
      data = JSON.parse(fs.readFileSync(FILE, 'utf8')); return;
    }
  } catch (e) { console.error('[hosting] laden mislukt:', e.message); }
  data = {};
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
  } catch (e) { console.error('[hosting] opslaan mislukt:', e.message); }
}

// ---------- Helpers ----------
const unix = (ms) => Math.floor(ms / 1000);
const dagenOver = (h) => Math.max(0, Math.ceil((h.endsAt - Date.now()) / DAG));
const dagTekst = (n) => `${n} ${n === 1 ? 'dag' : 'dagen'}`;
const ownerId = () => OWNER_IDS[0];
const idOf = (s) => s?.match(/^<@!?(\d+)>$/)?.[1] || (/^\d{15,25}$/.test(s || '') ? s : null);
const say = (m, text) => m.reply({ content: text, allowedMentions: { parse: [], repliedUser: false } });

function balk(h) {
  const totaal = Math.max(1, h.totalDays);
  const over = Math.min(dagenOver(h), totaal);
  const vol = Math.round((over / totaal) * 10);
  return '▰'.repeat(vol) + '▱'.repeat(10 - vol);
}

const koopRij = () => {
  const row = new ActionRowBuilder();
  const id = ownerId();
  if (id) {
    row.addComponents(
      new ButtonBuilder().setLabel('Meer kopen').setEmoji('🛒').setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/users/${id}`),
    );
  }
  return row.components.length ? [row] : [];
};

function statusBericht(h, { nieuw = false, verlengd = false } = {}) {
  const n = dagenOver(h);
  const laatste = n <= 1;
  const e = new EmbedBuilder()
    .setColor(n <= WARN_BIJ ? WARN_COLOR : COLOR)
    .setTitle(nieuw ? '🖥️ Hosting geactiveerd' : verlengd ? '🖥️ Hosting verlengd' : '🖥️ Hosting-tijd')
    .setDescription(
      `# ${dagTekst(n)} over\n` +
      `${balk(h)}\n` +
      `${laatste ? '**Laatste dag!** Verleng nu zodat je niet offline gaat.' : `Je hosting loopt tot <t:${unix(h.endsAt)}:D> (<t:${unix(h.endsAt)}:R>).`}\n\n` +
      `Wil je meer hosting-tijd? Klik op **Meer kopen**.`
    );
  return { embeds: [e], components: koopRij() };
}

function verlopenBericht() {
  const e = new EmbedBuilder().setColor(DANGER_COLOR)
    .setTitle('🖥️ Hosting verlopen')
    .setDescription('# 0 dagen over\nJe hosting-tijd is afgelopen.\nWil je weer online? Klik op **Meer kopen**.');
  return { embeds: [e], components: koopRij() };
}

async function stuurDM(client, userId, payload) {
  try {
    const user = await client.users.fetch(userId);
    await user.send(payload);
    return true;
  } catch { return false; }
}

// Zelfde bericht ook in het hosting-kanaal (met ping), zodat het ook werkt als DM's dicht staan
async function stuurKanaal(client, userId, payload) {
  if (!KANAAL_ID) return false;
  try {
    const ch = await client.channels.fetch(KANAAL_ID);
    await ch.send({ ...payload, content: `<@${userId}>`, allowedMentions: { users: [userId] } });
    return true;
  } catch (e) {
    console.error('[hosting] kanaalbericht mislukt:', e.message);
    return false;
  }
}

// ---------- Registratie ----------
export default function setupHosting(client) {
  // Dagelijkse controle: elke 5 minuten kijken wie een bericht moet krijgen.
  async function tick() {
    if (!client.isReady()) return;
    await load();
    const nu = Date.now();
    let veranderd = false;

    for (const [userId, h] of Object.entries(data)) {
      // verlopen
      if (nu >= h.endsAt) {
        await stuurDM(client, userId, verlopenBericht());
        await stuurKanaal(client, userId, verlopenBericht());
        if (ownerId()) await stuurDM(client, ownerId(), { content: `⏰ De hosting-tijd van <@${userId}> is verlopen.`, allowedMentions: { parse: [] } });
        delete data[userId];
        veranderd = true;
        continue;
      }
      // dagelijks bericht
      if (nu >= h.nextAt) {
        await stuurDM(client, userId, statusBericht(h));
        await stuurKanaal(client, userId, statusBericht(h));
        while (h.nextAt <= nu) h.nextAt += DAG;
        veranderd = true;
      }
    }
    if (veranderd) await save();
  }
  setTimeout(() => tick().catch(e => console.error('[hosting] tick:', e)), 20_000);
  setInterval(() => tick().catch(e => console.error('[hosting] tick:', e)), CHECK_MS);

  // Commando
  client.on('messageCreate', async (m) => {
    try {
      if (m.author.bot || !m.guild || !m.member) return;
      const [cmd, ...args] = m.content.trim().split(/\s+/);
      if (cmd.toLowerCase() !== CMD) return;
      if (!isStaff(m.member)) return say(m, '⛔ Alleen staff kan dit commando gebruiken.');
      await load();

      const sub = (args[0] || '').toLowerCase();

      // !hostingtijd lijst
      if (sub === 'lijst' || sub === 'list') {
        const regels = Object.entries(data)
          .sort((a, b) => a[1].endsAt - b[1].endsAt)
          .slice(0, 25)
          .map(([id, h]) => `<@${id}> • **${dagTekst(dagenOver(h))}** • tot <t:${unix(h.endsAt)}:D>`);
        const e = new EmbedBuilder().setColor(COLOR).setTitle('🖥️ Lopende hosting-tijden')
          .setDescription(regels.join('\n') || 'Niemand heeft op dit moment hosting-tijd.');
        return m.reply({ embeds: [e], allowedMentions: { parse: [], repliedUser: false } });
      }

      // !hostingtijd stop @lid
      if (sub === 'stop') {
        const id = idOf(args[1]);
        if (!id) return say(m, `❌ Gebruik: \`${CMD} stop <@lid>\``);
        if (!data[id]) return say(m, '❌ Die persoon heeft geen lopende hosting-tijd.');
        delete data[id];
        await save();
        return say(m, `✅ De hosting-tijd van <@${id}> is gestopt. Er komen geen berichten meer.`);
      }

      // !hostingtijd @lid 30 dagen   /   !hostingtijd @lid +10 dagen
      const id = idOf(args[0]);
      const match = (args[1] || '').match(/^(\+?)(\d+)(d|dag|dagen)?$/i);
      if (!id || !match) {
        return say(m,
          '❌ Gebruik:\n' +
          `\`${CMD} <@lid> <dagen>\`  bijv. \`${CMD} @lid 30 dagen\`\n` +
          `\`${CMD} <@lid> +<dagen>\`  telt dagen op\n` +
          `\`${CMD} stop <@lid>\`  •  \`${CMD} lijst\``);
      }
      const dagen = parseInt(match[2], 10);
      if (!(dagen >= 1 && dagen <= MAX_DAGEN)) return say(m, `❌ Kies tussen 1 en ${MAX_DAGEN} dagen.`);

      const lid = await m.guild.members.fetch(id).catch(() => null);
      if (!lid) return say(m, '❌ Dat lid zit niet in de server.');
      if (lid.user.bot) return say(m, '❌ Dat is een bot.');

      const nu = Date.now();
      const bestaand = data[id];
      const optellen = match[1] === '+' && bestaand && bestaand.endsAt > nu;
      let h;
      if (optellen) {
        h = bestaand;
        h.endsAt += dagen * DAG;
        h.totalDays = dagenOver(h);
      } else {
        h = { guildId: m.guild.id, startedAt: nu, endsAt: nu + dagen * DAG, totalDays: dagen, nextAt: nu + DAG, by: m.author.id };
      }
      data[id] = h;
      await save();

      // meteen versturen: DM + hosting-kanaal
      const gelukt = await stuurDM(client, id, statusBericht(h, { nieuw: !optellen, verlengd: optellen }));
      const inKanaal = await stuurKanaal(client, id, statusBericht(h, { nieuw: !optellen, verlengd: optellen }));
      const e = new EmbedBuilder().setColor(gelukt ? COLOR : WARN_COLOR)
        .setTitle(optellen ? '✅ Hosting verlengd' : '✅ Hosting-tijd ingesteld')
        .setDescription(
          `<@${id}> heeft nu **${dagTekst(dagenOver(h))}** hosting-tijd (tot <t:${unix(h.endsAt)}:D>).\n` +
          `Er is meteen een bericht gestuurd${inKanaal ? ` (ook in <#${KANAAL_ID}>)` : ''}. Elke dag volgt een update met de resterende dagen.` +
          (gelukt ? '' : '\n\n⚠️ Ik kon geen DM sturen (DM\'s staan uit). De berichten worden wel gewoon geprobeerd.')
        );
      return m.reply({ embeds: [e], allowedMentions: { parse: [], repliedUser: false } });
    } catch (err) {
      console.error('[hosting] commando mislukt:', err);
      m.reply({ content: `❌ Mislukt: ${err.message}`, allowedMentions: { repliedUser: false } }).catch(() => {});
    }
  });

  console.log('[hosting] actief');
}
