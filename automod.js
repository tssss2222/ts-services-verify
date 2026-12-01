// automod.js — Anti-link en anti-spam (te vaak taggen van de eigenaar) voor TS SERVICES
// Wordt automatisch gestart door staff.js, je hoeft hier niets extra voor te doen.
// Aan/uit zetten:  -anti link aan|uit   en   -anti spam aan|uit   (of via !staff > Instellingen)
//
// De bot heeft rechten nodig: Berichten beheren (verwijderen) en Leden time-outen.

import { getSettings, addLog, isStaff, isOwner, doAction, OWNER_IDS, TICKET_CATEGORY_ID } from './staff.js';

const LINK_RE = /(?:https?:\/\/|www\.)[^\s<>]+|discord(?:app)?\.(?:gg|com\/invite)\/[^\s<>]+|\b[a-z0-9-]{2,}\.(?:com|nl|net|org|gg|io|xyz|me|tv|ly|co|be|de|eu|info|shop|store|site|online|app|dev|link|click)\b(?:\/[^\s<>]*)?/gi;

function hasBlockedLink(text, whitelist) {
  const found = text.match(LINK_RE) || [];
  return found.some((l) => {
    const host = l.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0].toLowerCase();
    return !whitelist.some((w) => host === w || host.endsWith('.' + w));
  });
}

const note = async (channel, text) => {
  const r = await channel.send({ content: text, allowedMentions: { parse: [] } }).catch(() => null);
  if (r) setTimeout(() => r.delete().catch(() => {}), 6000);
};

// userId -> [{ t, msg }]
const pings = new Map();

export default function setupAutomod(client) {
  async function checkLink(m) {
    const s = await getSettings();
    if (!s.antiLink || !m.content) return false;
    if (TICKET_CATEGORY_ID && m.channel.parentId === TICKET_CATEGORY_ID) return false; // klanten sturen links in tickets
    if (!hasBlockedLink(m.content, s.linkWhitelist || [])) return false;

    await m.delete().catch(() => {});
    await note(m.channel, `🔗 <@${m.author.id}>, links zijn hier niet toegestaan.`);
    await addLog(m.guild, `🔗 Link van <@${m.author.id}> verwijderd in <#${m.channel.id}>`);
    // telt mee als waarschuwing (en dus ook voor de auto-timeout uit Instellingen)
    await doAction({ guild: m.guild, member: m.guild.members.me, user: client.user }, 'warn', m.author.id, 'Automod: link gestuurd', 0).catch(() => {});
    return true;
  }

  async function checkPings(m) {
    const s = await getSettings();
    if (!s.antiSpam || !m.mentions.users.size) return;
    if (!m.mentions.users.some((u) => OWNER_IDS.includes(u.id))) return;

    const now = Date.now();
    const key = `${m.guild.id}:${m.author.id}`;
    const list = (pings.get(key) || []).filter((p) => now - p.t < s.antiPingWindow * 1000);
    list.push({ t: now, msg: m });
    pings.set(key, list);

    if (list.length >= s.antiPingMax) {
      pings.delete(key);
      for (const p of list) p.msg.delete().catch(() => {});
      const ok = m.member?.moderatable
        ? await m.member.timeout(s.antiPingTimeout * 60 * 1000, 'Automod: eigenaar te vaak getagd').then(() => true).catch(() => false)
        : false;
      await note(m.channel, `📵 <@${m.author.id}> heeft de eigenaar te vaak getagd${ok ? ` en kreeg ${s.antiPingTimeout} min timeout` : ''}. Open een ticket als je hulp nodig hebt.`);
      await addLog(m.guild, `📵 <@${m.author.id}> tagde de eigenaar ${list.length}x in ${s.antiPingWindow}s${ok ? ` → ${s.antiPingTimeout} min timeout` : ''}`);
    } else if (list.length === s.antiPingMax - 1) {
      await note(m.channel, `⚠️ <@${m.author.id}>, tag de eigenaar niet te vaak. Open een ticket als je hulp nodig hebt.`);
    }
  }

  const skip = (m) => !m.guild || !m.author || m.author.bot || !m.member || isStaff(m.member) || isOwner(m.member);

  client.on('messageCreate', async (m) => {
    try {
      if (skip(m)) return;
      if (await checkLink(m)) return;
      await checkPings(m);
    } catch (e) { console.error('[automod]', e); }
  });

  // bewerkte berichten (link er achteraf in zetten)
  client.on('messageUpdate', async (_old, m) => {
    try {
      if (m.partial || skip(m)) return;
      await checkLink(m);
    } catch (e) { console.error('[automod]', e); }
  });

  console.log('[automod] actief');
}
