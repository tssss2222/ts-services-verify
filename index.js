const { Client, GatewayIntentBits, Partials, ChannelType } = require('discord.js');

// ============ INSTELLINGEN ============
// Token NOOIT hardcoded. Zet 'm als environment variable DISCORD_TOKEN
// (Render -> Environment -> Add Environment Variable).
const TOKEN = process.env.DISCORD_TOKEN;

if (!TOKEN) {
  console.error('Geen DISCORD_TOKEN gevonden in environment variables. Stop.');
  process.exit(1);
}

// Het commando dat de reset triggert (typ dit als gewoon bericht, geen slash-command)
const TRIGGER = '.reset';

// Naam van het kanaal dat na de reset overblijft
const RESET_CHANNEL_NAME = 'reset';
// Bericht dat in dat kanaal wordt gezet
const RESET_MESSAGE = 'reset';

// OPTIONEEL: als je dit ooit wel wil afschermen tot specifieke mensen,
// zet dan hun user-ID's hieronder in de array en zet RESTRICT_TO_ALLOWED_USERS op true.
// Nu staat het UIT (iedereen kan het).
const ALLOWED_USER_IDS = [
  // '123456789012345678',
];
const RESTRICT_TO_ALLOWED_USERS = false; // zet op true om de whitelist hierboven te gebruiken

// ======================================

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // LET OP: "privileged intent",
    // moet aangezet worden in de Developer Portal onder je bot -> "Message Content Intent".
  ],
  partials: [Partials.Channel],
});

client.once('ready', () => {
  console.log(`Ingelogd als ${client.user.tag}`);
  console.log(`Actief in ${client.guilds.cache.size} server(s).`);
});

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;
  if (!message.guild) return; // alleen in servers, niet in DMs
  if (message.content.trim().toLowerCase() !== TRIGGER) return;

  // Optionele whitelist-check (standaard uitgeschakeld, zie instellingen hierboven)
  if (RESTRICT_TO_ALLOWED_USERS && !ALLOWED_USER_IDS.includes(message.author.id)) {
    return;
  }

  const guild = message.guild;

  // Bericht van de gebruiker verwijderen
  try {
    await message.delete();
  } catch (err) {
    console.error('Kon trigger-bericht niet verwijderen:', err.message);
  }

  console.log(`.reset getriggerd door ${message.author.tag} in server "${guild.name}" (${guild.id})`);

  let result;
  try {
    result = await performFullReset(guild);
  } catch (err) {
    console.error(`Reset mislukt in server "${guild.name}":`, err);
    await sendDM(
      message.author,
      `❌ Reset in **${guild.name}** is mislukt: ${err.message || 'onbekende fout'}`
    );
    return;
  }

  // Samenvatting ALLEEN naar de uitvoerder sturen, nooit in de server zelf.
  await sendDM(
    message.author,
    `✅ Reset voltooid in **${guild.name}**\n` +
      `• ${result.channelsDeleted} kanalen/categorieen verwijderd\n` +
      `• ${result.rolesDeleted} rollen verwijderd${result.rolesSkipped ? ` (${result.rolesSkipped} overgeslagen, stonden gelijk/hoger dan de bot)` : ''}\n` +
      `• Nieuw kanaal: #${RESET_CHANNEL_NAME}`
  );
});

async function sendDM(user, content) {
  try {
    await user.send(content);
  } catch (err) {
    // Gebruiker heeft DM's dicht staan ofzo; dan loggen we het alleen in de hosting-console,
    // niet in de server.
    console.error(`Kon geen DM sturen naar ${user.tag}:`, err.message);
  }
}

// Verwijdert ALLES (kanalen, categorieen, rollen) en maakt daarna
// 1 tekstkanaal aan met het reset-bericht erin. Geeft een samenvatting terug.
async function performFullReset(guild) {
  // --- 1. Alle kanalen en categorieen verwijderen ---
  const allChannels = [...guild.channels.cache.values()];
  const normalChannels = allChannels.filter((c) => c.type !== ChannelType.GuildCategory);
  const categories = allChannels.filter((c) => c.type === ChannelType.GuildCategory);

  // Alles tegelijk verwijderen i.p.v. één voor één met pauze — discord.js regelt
  // rate-limits zelf al, dus dit is veel sneller dan handmatig wachten.
  // Gewone kanalen eerst, categorieën daarna (anders kunnen "parent"-fouten optreden).
  const channelResults = await Promise.allSettled(
    normalChannels.map((channel) => channel.delete('.reset commando'))
  );
  const categoryResults = await Promise.allSettled(
    categories.map((channel) => channel.delete('.reset commando'))
  );

  let channelsDeleted = 0;
  for (const r of [...channelResults, ...categoryResults]) {
    if (r.status === 'fulfilled') channelsDeleted++;
    else console.error('Kon een kanaal niet verwijderen:', r.reason?.message);
  }

  // --- 2. Alle rollen verwijderen (behalve @everyone, managed-rollen en rollen >= bot-rol) ---
  const roles = [...guild.roles.cache.values()];
  const me = await guild.members.fetchMe();
  const myHighestPosition = me.roles.highest.position;

  let rolesSkipped = 0;
  const rolesToDelete = [];
  for (const role of roles) {
    if (role.id === guild.id) continue; // @everyone
    if (role.managed) continue; // bot/integratie-rollen
    if (role.position >= myHighestPosition) {
      rolesSkipped++;
      continue;
    }
    rolesToDelete.push(role);
  }

  const roleResults = await Promise.allSettled(
    rolesToDelete.map((role) => role.delete('.reset commando'))
  );

  let rolesDeleted = 0;
  for (const r of roleResults) {
    if (r.status === 'fulfilled') rolesDeleted++;
    else console.error('Kon een rol niet verwijderen:', r.reason?.message);
  }

  // --- 3. Een kanaal aanmaken (zonder bericht erin — er komt niets zichtbaars in de server) ---
  await guild.channels.create({
    name: RESET_CHANNEL_NAME,
    type: ChannelType.GuildText,
    reason: '.reset commando',
  });

  console.log(`Reset voltooid in "${guild.name}". Kanaal "${RESET_CHANNEL_NAME}" aangemaakt.`);

  return { channelsDeleted, rolesDeleted, rolesSkipped };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

client.login(TOKEN);
