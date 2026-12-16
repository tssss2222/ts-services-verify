const { Client, GatewayIntentBits, PermissionFlagsBits, SlashCommandBuilder, REST, Routes } = require('discord.js');

// ============ INSTELLINGEN ============
const TOKEN = 'MTU3MjM4NTQ1MzIwNDU3NDM0OQ.GABrI8.SwMKLrS5QFOoCpZ5ZPU0HCiuOjtiOjRMUvKVAM';
const CLIENT_ID = '1572385453204574349'; // Application ID uit de Developer Portal

// Standaard kanalen (gebruikt als je nog niets hebt gekozen met /choosechannels)
const DEFAULT_CHANNELS = [
  { name: 'algemeen', category: 'Algemeen' },
  { name: 'mededelingen', category: 'Algemeen' },
  { name: 'regels', category: 'Algemeen' },
  { name: 'chat', category: 'Chatten' },
  { name: 'memes', category: 'Chatten' },
  { name: 'media', category: 'Chatten' },
  { name: 'bot-commands', category: 'Bots' },
];

// Opslag per server: Map<guildId, array van {name, category}>
const chosenChannels = new Map();

// ======================================

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// Slash commands registreren
const commands = [
  new SlashCommandBuilder()
    .setName('choosechannels')
    .setDescription('Kies de kanalen die de bot moet aanmaken bij /reset')
    .addStringOption(option =>
      option
        .setName('namen')
        .setDescription('Namen gescheiden door komma. Optioneel categorie met :  (bijv. chat, regels:Informatie)')
        .setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('reset')
    .setDescription('Verwijdert ALLE kanalen en maakt de gekozen kanalen aan')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName('createchannel')
    .setDescription('Maakt 30 text-kanalen met dezelfde naam')
    .addStringOption(option =>
      option
        .setName('naam')
        .setDescription('De naam die alle 30 kanalen moeten krijgen')
        .setRequired(true)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
].map(command => command.toJSON());

// Commands registreren
const rest = new REST({ version: '10' }).setToken(TOKEN);
(async () => {
  try {
    console.log('Slash commands registreren...');
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log('Slash commands succesvol geregistreerd!');
  } catch (error) {
    console.error(error);
  }
})();

client.once('ready', () => {
  console.log(Ingelogd als ${client.user.tag});
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName, guild } = interaction;

  // ========== /choosechannels ==========
  if (commandName === 'choosechannels') {
    await interaction.deferReply({ ephemeral: true });

    const input = interaction.options.getString('namen');
    const channels = [];

    for (const part of input.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;

      let name, category = null;

      if (trimmed.includes(':')) {
        const [n, c] = trimmed.split(':', 2);
        name = n.trim().toLowerCase().replace(/\s+/g, '-');
        category = c.trim();
      } else {
        name = trimmed.toLowerCase().replace(/\s+/g, '-');
      }

      if (name) channels.push({ name, category });
    }

    if (channels.length === 0) {
      return interaction.editReply('Geen geldige kanalen opgegeven.');
    }

    chosenChannels.set(guild.id, channels);

    const preview = channels.map(ch =>
      ch.category
        ? • \#${ch.name}` in categorie ${ch.category}
        : • `#${ch.name}` (geen categorie)
    ).join('\n');

    await interaction.editReply(
      :white_check_mark: ${channels.length} kanalen opgeslagen voor `/reset`:\n\n${preview}\n\n +
      Gebruik nu `/reset` om alle huidige kanalen te verwijderen en deze aan te maken.
    );
  }

  // ========== /reset ==========
  if (commandName === 'reset') {
    await interaction.deferReply({ ephemeral: true });

    const channelsToCreate = chosenChannels.get(guild.id) || DEFAULT_CHANNELS;

    // 1. Alle kanalen verwijderen
    let deleted = 0;
    const channels = [...guild.channels.cache.values()];

    for (const channel of channels) {
      try {
        await channel.delete(Reset door ${interaction.user.tag});
        deleted++;
        await delay(400);
      } catch (err) {
        console.error(Kon ${channel.name} niet verwijderen:, err.message);
      }
    }

    // 2. Nieuwe categorieën + kanalen aanmaken
    const createdCategories = new Map();
    let createdCount = 0;

    for (const { name, category } of channelsToCreate) {
      let categoryChannel = null;

      if (category) {
        if (!createdCategories.has(category)) {
          const cat = await guild.channels.create({
            name: category,
            type: 4, // Category
          });
          createdCategories.set(category, cat);
          await delay(300);
        }
        categoryChannel = createdCategories.get(category);
      }

      await guild.channels.create({
        name,
        type: 0, // Text channel
        parent: categoryChannel ? categoryChannel.id : null,
      });

      createdCount++;
      await delay(300);
    }

    await interaction.editReply(
      :white_check_mark: Reset voltooid!\n +
      • ${deleted} kanalen verwijderd\n +
      • ${createdCount} nieuwe kanalen aangemaakt`
    );
  }

  // ========== /createchannel ==========
  if (commandName === 'createchannel') {
    await interaction.deferReply({ ephemeral: true });

    const nameInput = interaction.options.getString('naam');
    const baseName = nameInput.trim().toLowerCase().replace(/\s+/g, '-');

    if (!baseName) {
      return interaction.editReply('Geen geldige naam opgegeven.');
    }
const created = [];
    let errors = 0;
    const AANTAL = 30;

    for (let i = 0; i < AANTAL; i++) {
      try {
        const channel = await guild.channels.create({
          name: baseName, //Exact dezelfde naam
          type: 0, // Text channel
        });

        created.push(channel.toString());
        await delay(400);
      } catch (err) {
        console.error(Fout bij aanmaken van kanaal ${i + 1}:, err.message);
        errors++;
      }
    }

    let reply = ✅ **${created.length}** kanalen aangemaakt met de naam \#${baseName}`;

    if (errors > 0) {
      reply += \n:warning: ${errors} kanalen lukten niet (rate-limit of rechten).;
    }

    if (created.length > 0) {
      reply += \n\nEerste paar kanalen:\n${created.slice(0, 10).join('\n')};
      if (created.length > 10) {
        reply += \n... en ${created.length - 10} meer`;
      }
    }

    await interaction.editReply(reply);
  }
});

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

client.login(TOKEN);
