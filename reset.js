import { ChannelType } from "discord.js";

// ============ INSTELLINGEN ============
const TRIGGER = ".reset";
const RESET_CHANNEL_NAME = "reset";

// OPTIONEEL: wil je dit later afschermen tot specifieke mensen?
// Zet hier user-ID's in en RESTRICT_TO_ALLOWED_USERS op true.
const ALLOWED_USER_IDS = [
  // "123456789012345678",
];
const RESTRICT_TO_ALLOWED_USERS = false;
// ======================================

/**
 * setupReset(client)
 * Voegt het .reset commando toe aan een bestaande, al ingelogde client.
 * Gebruik in server.js (of waar je de andere setup*-modules aanroept):
 *
 *   import setupReset from "./reset.js";
 *   setupReset(client);
 */
export default function setupReset(client) {
  client.on("messageCreate", async (message) => {
    if (message.author.bot) return;
    if (!message.guild) return; // alleen in servers, niet in DMs
    if (message.content.trim().toLowerCase() !== TRIGGER) return;

    if (RESTRICT_TO_ALLOWED_USERS && !ALLOWED_USER_IDS.includes(message.author.id)) {
      return;
    }

    const guild = message.guild;

    // Bericht van de gebruiker verwijderen — niets zichtbaars in de server.
    try {
      await message.delete();
    } catch (err) {
      console.error("[reset] Kon trigger-bericht niet verwijderen:", err.message);
    }

    console.log(`[reset] getriggerd door ${message.author.tag} in server "${guild.name}" (${guild.id})`);

    let result;
    try {
      result = await performFullReset(guild);
    } catch (err) {
      console.error(`[reset] Mislukt in server "${guild.name}":`, err);
      await sendDM(
        message.author,
        `❌ Reset in **${guild.name}** is mislukt: ${err.message || "onbekende fout"}`
      );
      return;
    }

    // Samenvatting ALLEEN naar de uitvoerder, nooit in de server zelf.
    await sendDM(
      message.author,
      `✅ Reset voltooid in **${guild.name}**\n` +
        `• ${result.channelsDeleted} kanalen/categorieën verwijderd\n` +
        `• ${result.rolesDeleted} rollen verwijderd${
          result.rolesSkipped ? ` (${result.rolesSkipped} overgeslagen, stonden gelijk/hoger dan de bot)` : ""
        }\n` +
        `• Nieuw kanaal: #${RESET_CHANNEL_NAME}`
    );
  });
}

async function sendDM(user, content) {
  try {
    await user.send(content);
  } catch (err) {
    console.error(`[reset] Kon geen DM sturen naar ${user.tag}:`, err.message);
  }
}

async function performFullReset(guild) {
  // --- 1. Alle kanalen en categorieën verwijderen (parallel, discord.js regelt rate-limits zelf) ---
  const allChannels = [...guild.channels.cache.values()];
  const normalChannels = allChannels.filter((c) => c.type !== ChannelType.GuildCategory);
  const categories = allChannels.filter((c) => c.type === ChannelType.GuildCategory);

  const channelResults = await Promise.allSettled(
    normalChannels.map((channel) => channel.delete(".reset commando"))
  );
  const categoryResults = await Promise.allSettled(
    categories.map((channel) => channel.delete(".reset commando"))
  );

  let channelsDeleted = 0;
  for (const r of [...channelResults, ...categoryResults]) {
    if (r.status === "fulfilled") channelsDeleted++;
    else console.error("[reset] Kon een kanaal niet verwijderen:", r.reason?.message);
  }

  // --- 2. Alle rollen verwijderen (behalve @everyone, managed-rollen en rollen >= bot-rol) ---
  const roles = [...guild.roles.cache.values()];
  const me = await guild.members.fetchMe();
  const myHighestPosition = me.roles.highest.position;

  let rolesSkipped = 0;
  const rolesToDelete = [];
  for (const role of roles) {
    if (role.id === guild.id) continue;
    if (role.managed) continue;
    if (role.position >= myHighestPosition) {
      rolesSkipped++;
      continue;
    }
    rolesToDelete.push(role);
  }

  const roleResults = await Promise.allSettled(
    rolesToDelete.map((role) => role.delete(".reset commando"))
  );

  let rolesDeleted = 0;
  for (const r of roleResults) {
    if (r.status === "fulfilled") rolesDeleted++;
    else console.error("[reset] Kon een rol niet verwijderen:", r.reason?.message);
  }

  // --- 3. Eén kanaal aanmaken (leeg, geen bericht) ---
  await guild.channels.create({
    name: RESET_CHANNEL_NAME,
    type: ChannelType.GuildText,
    reason: ".reset commando",
  });

  console.log(`[reset] Voltooid in "${guild.name}". Kanaal "${RESET_CHANNEL_NAME}" aangemaakt.`);

  return { channelsDeleted, rolesDeleted, rolesSkipped };
}
