// reset-server.js
// Discord.js v14 — verwijdert ALLE kanalen, categorieën en rollen van een server
// en maakt daarna 1 tekstkanaal "reset" aan met een bericht "reset" erin.
//
// LET OP: dit is destructief en NIET terug te draaien. Test dit eerst op een
// test-server voordat je het op je echte server draait.
//
// Benodigdheden:
//   npm install discord.js
//
// Gebruik:
//   1. Zet je bot token en server-ID (guildId) hieronder in, of gebruik een .env bestand.
//   2. Zorg dat de bot de rechten "Manage Channels" en "Manage Roles" heeft,
//      en dat zijn eigen rol HOGER staat dan de rollen die je wil verwijderen.
//   3. node reset-server.js

const { Client, GatewayIntentBits, PermissionsBitField, ChannelType } = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN || 'JOUW_BOT_TOKEN_HIER';
const GUILD_ID = process.env.GUILD_ID || 'JOUW_SERVER_ID_HIER';

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

async function resetServer(guild) {
  console.log(`Start reset van server: ${guild.name}`);

  // --- 1. Alle kanalen (en categorieën) verwijderen ---
  const channels = await guild.channels.fetch();
  for (const [, channel] of channels) {
    if (!channel) continue;
    try {
      await channel.delete('Server reset');
      console.log(`Kanaal verwijderd: ${channel.name}`);
    } catch (err) {
      console.error(`Kon kanaal ${channel.name} niet verwijderen:`, err.message);
    }
  }

  // --- 2. Alle rollen verwijderen (behalve @everyone en rollen die hoger/gelijk zijn dan de bot) ---
  const roles = await guild.roles.fetch();
  const me = await guild.members.fetchMe();
  const myHighestPosition = me.roles.highest.position;

  for (const [, role] of roles) {
    if (role.id === guild.id) continue; // @everyone kan niet verwijderd worden
    if (role.managed) continue; // bot/integratie-rollen overslaan
    if (role.position >= myHighestPosition) {
      console.warn(`Overgeslagen (rol staat gelijk/hoger dan bot): ${role.name}`);
      continue;
    }
    try {
      await role.delete('Server reset');
      console.log(`Rol verwijderd: ${role.name}`);
    } catch (err) {
      console.error(`Kon rol ${role.name} niet verwijderen:`, err.message);
    }
  }

  // --- 3. Nieuw kanaal "reset" aanmaken met een bericht ---
  const newChannel = await guild.channels.create({
    name: 'reset',
    type: ChannelType.GuildText,
    reason: 'Server reset — nieuw kanaal',
  });

  await newChannel.send('reset');

  console.log('Reset voltooid. Kanaal "reset" aangemaakt.');
}

client.once('ready', async () => {
  console.log(`Ingelogd als ${client.user.tag}`);

  try {
    const guild = await client.guilds.fetch(GUILD_ID);

    // Check of bot Administrator of de juiste rechten heeft
    const me = await guild.members.fetchMe();
    if (!me.permissions.has(PermissionsBitField.Flags.Administrator)) {
      console.error('Bot heeft geen Administrator-rechten. Stop.');
      process.exit(1);
    }

    await resetServer(guild);
  } catch (err) {
    console.error('Fout tijdens reset:', err);
  } finally {
    process.exit(0);
  }
});

client.login(TOKEN);
