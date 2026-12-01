// welcome.js — Welkomstkaart voor TS SERVICES (discord.js v14)
// Gebruik in je hoofdbestand:
//   import setupWelcome from './welcome.js';  setupWelcome(client);
//
// Vereist:
//   npm i @napi-rs/canvas
//   Intent GatewayIntentBits.GuildMembers in new Client({ intents: [...] })
//   + "Server Members Intent" aanzetten in de Discord Developer Portal (Bot > Privileged Gateway Intents)
//
// Kanaal en aan/uit stel je in via !staff > Instellingen (standaard: 1573473602240512051).
// Test: typ !welkomtest (alleen Administrator) om de kaart voor jezelf te zien.

import { createCanvas, loadImage } from '@napi-rs/canvas';
import { AttachmentBuilder } from 'discord.js';
import { getSettings } from './staff.js';

const W = 1000;
const H = 360;
const DEFAULT_CHANNEL = '1573473602240512051';

// Vaste "sterren" zodat de kaart er altijd goed uitziet
function stars(ctx) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 90; n++) {
    const x = rnd() * W, y = rnd() * H, r = rnd() * 1.8 + 0.3;
    ctx.globalAlpha = 0.25 + rnd() * 0.6;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = '#bfe9ff'; ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function fitText(ctx, text, maxWidth, startSize, weight = 'bold') {
  let size = startSize;
  do {
    ctx.font = `${weight} ${size}px sans-serif`;
    size -= 2;
  } while (ctx.measureText(text).width > maxWidth && size > 18);
  return ctx.font;
}

export async function makeWelcomeCard(member) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Achtergrond
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#020b24'); bg.addColorStop(0.5, '#06214f'); bg.addColorStop(1, '#030f33');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.25, H / 2, 20, W * 0.25, H / 2, 380);
  glow.addColorStop(0, 'rgba(0,191,255,0.35)'); glow.addColorStop(1, 'rgba(0,191,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  stars(ctx);

  // Neon rand
  ctx.strokeStyle = '#00BFFF'; ctx.lineWidth = 4;
  ctx.shadowColor = '#00BFFF'; ctx.shadowBlur = 18;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.shadowBlur = 0;

  // Avatar met gloed
  const cx = 190, cy = H / 2, R = 105;
  ctx.shadowColor = '#00BFFF'; ctx.shadowBlur = 30;
  ctx.beginPath(); ctx.arc(cx, cy, R + 8, 0, Math.PI * 2);
  ctx.fillStyle = '#00BFFF'; ctx.fill();
  ctx.shadowBlur = 0;
  try {
    const url = member.user.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true });
    const res = await fetch(url);
    const img = await loadImage(Buffer.from(await res.arrayBuffer()));
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
    ctx.drawImage(img, cx - R, cy - R, R * 2, R * 2);
    ctx.restore();
  } catch {
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = '#0a2a5e'; ctx.fill();
  }

  // Tekst
  const tx = 345, maxW = W - tx - 50;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#7fdcff'; ctx.font = 'bold 30px sans-serif';
  ctx.shadowColor = '#00BFFF'; ctx.shadowBlur = 10;
  ctx.fillText('WELKOM BIJ', tx, 120);

  ctx.fillStyle = '#ffffff'; ctx.shadowBlur = 22;
  ctx.font = 'bold 78px sans-serif';
  ctx.fillText('TS SERVICES', tx, 200);
  ctx.shadowBlur = 0;

  const name = member.displayName || member.user.username;
  ctx.fillStyle = '#00BFFF';
  ctx.font = fitText(ctx, name, maxW, 48);
  ctx.fillText(name, tx, 265);

  ctx.fillStyle = '#9fb8d8'; ctx.font = '26px sans-serif';
  ctx.fillText(`Jij bent lid #${member.guild.memberCount}`, tx, 310);

  return canvas.toBuffer('image/png');
}

async function sendWelcome(member, channel) {
  const png = await makeWelcomeCard(member);
  const file = new AttachmentBuilder(png, { name: 'welkom.png' });
  await channel.send({
    content: `👋 Welkom <@${member.id}>! Je bent lid **#${member.guild.memberCount}** van **${member.guild.name}**.`,
    files: [file],
    allowedMentions: { users: [member.id] },
  });
}

export default function setupWelcome(client) {
  client.on('guildMemberAdd', async (member) => {
    try {
      if (member.user.bot) return;
      const s = await getSettings().catch(() => ({ welcomeEnabled: true, welcomeChannel: DEFAULT_CHANNEL }));
      if (!s.welcomeEnabled) return;
      const channel = member.guild.channels.cache.get(s.welcomeChannel || DEFAULT_CHANNEL)
        || await member.guild.channels.fetch(s.welcomeChannel || DEFAULT_CHANNEL).catch(() => null);
      if (!channel?.isTextBased()) return console.error('[welcome] kanaal niet gevonden');
      await sendWelcome(member, channel);
    } catch (e) { console.error('[welcome]', e); }
  });

  // Testcommando: !welkomtest
  client.on('messageCreate', async (m) => {
    if (m.author.bot || !m.guild || m.content.trim().toLowerCase() !== '!welkomtest') return;
    if (!m.member?.permissions.has('Administrator')) return;
    try { await sendWelcome(m.member, m.channel); }
    catch (e) { console.error('[welcome]', e); m.reply('❌ Kaart maken mislukt, check de logs.').catch(() => {}); }
  });
}
