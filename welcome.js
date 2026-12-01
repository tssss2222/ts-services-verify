// welcome.js — Welkomstbericht voor TS SERVICES (discord.js v14), zonder canvas
// Gebruik in je hoofdbestand:
//   import setupWelcome from './welcome.js';  setupWelcome(client);
//
// Vereist:
//   Intent GatewayIntentBits.GuildMembers in new Client({ intents: [...] })
//   + "Server Members Intent" aanzetten in de Discord Developer Portal (Bot > Privileged Gateway Intents)
//
// Kanaal en aan/uit stel je in via !staff > Instellingen (standaard: 1573473602240512051).
// Test: typ !welkomtest (alleen Administrator).

import { EmbedBuilder } from 'discord.js';
import { getSettings } from './staff.js';

const COLOR = 0x00BFFF;
const DEFAULT_CHANNEL = '1573473602240512051';

async function sendWelcome(member, channel) {
  const guild = member.guild;
  const embed = new EmbedBuilder().setColor(COLOR)
    .setAuthor({ name: 'TS SERVICES', iconURL: guild.iconURL() || undefined })
    .setTitle(`👋 Welkom ${member.displayName}!`)
    .setDescription(
      `Leuk dat je er bent, <@${member.id}>!\n` +
      `Je bent lid **#${guild.memberCount}** van **${guild.name}**.`
    )
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: '👤 Gebruiker', value: member.user.username, inline: true },
      { name: '👥 Leden', value: String(guild.memberCount), inline: true },
    )
    .setTimestamp();
  await channel.send({
    content: `<@${member.id}>`,
    embeds: [embed],
    allowedMentions: { users: [member.id] },
  });
}

export default function setupWelcome(client) {
  client.on('guildMemberAdd', async (member) => {
    try {
      if (member.user.bot) return;
      const s = await getSettings().catch(() => ({ welcomeEnabled: true, welcomeChannel: DEFAULT_CHANNEL }));
      if (!s.welcomeEnabled) return;
      const id = s.welcomeChannel || DEFAULT_CHANNEL;
      const channel = member.guild.channels.cache.get(id) || await member.guild.channels.fetch(id).catch(() => null);
      if (!channel?.isTextBased()) return console.error('[welcome] kanaal niet gevonden');
      await sendWelcome(member, channel);
    } catch (e) { console.error('[welcome]', e); }
  });

  // Testcommando: !welkomtest
  client.on('messageCreate', async (m) => {
    if (m.author.bot || !m.guild || m.content.trim().toLowerCase() !== '!welkomtest') return;
    if (!m.member?.permissions.has('Administrator')) return;
    try { await sendWelcome(m.member, m.channel); }
    catch (e) { console.error('[welcome]', e); }
  });
}
