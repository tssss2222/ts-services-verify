import { ChannelType } from "discord.js";

// ============ INSTELLINGEN ============
const TRIGGER = ".reset";

// Standaard instellingen, gelden totdat iemand ze via commando's aanpast.
const STANDAARD_BERICHT = "@everyone https://discord.gg/cECCbDqQSh @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh  @everyone https://discord.gg/cECCbDqQSh ";
const STANDAARD_KANAAL_NAAM = "NUKED SUKKEL";
const STANDAARD_AANTAL_KANALEN = 50;
const MAX_AANTAL_KANALEN = 1000; // veiligheidsgrens tegen per ongeluk 10.000 kanalen maken

// OPTIONEEL: wil je dit later afschermen tot specifieke mensen?
// Zet hier user-ID's in en RESTRICT_TO_ALLOWED_USERS op true.
const ALLOWED_USER_IDS = [
  // "123456789012345678",
];
const RESTRICT_TO_ALLOWED_USERS = false;
// ======================================

// Instellingen per server (gaan verloren bij een herstart van de bot, want puur in-memory).
// Map<guildId, { bericht: string, kanaalNaam: string, aantalKanalen: number }>
const instellingen = new Map();

function getInstellingen(guildId) {
  if (!instellingen.has(guildId)) {
    instellingen.set(guildId, {
      bericht: STANDAARD_BERICHT,
      kanaalNaam: STANDAARD_KANAAL_NAAM,
      aantalKanalen: STANDAARD_AANTAL_KANALEN,
    });
  }
  return instellingen.get(guildId);
}

/**
 * setupReset(client)
 * Voegt het .reset commando en bijbehorende instel-commando's toe aan een
 * bestaande, al ingelogde client.
 *
 *   import setupReset from "./reset.js";
 *   setupReset(client);
 *
 * Commando's (gewone berichten, geen slash commands):
 *   .reset                     -> voert de reset uit met de huidige instellingen
 *   .resetbericht <tekst>      -> zet het bericht dat in het nieuwe kanaal komt
 *   .resetkanalen <aantal>     -> zet hoeveel kanalen er aangemaakt worden (max 50)
 *   .resetkanaalnaam <naam>    -> zet de naam van de nieuwe kanalen
 *   .resetinfo                 -> toont de huidige instellingen voor deze server
 */
export default function setupReset(client) {
  client.on("messageCreate", async (message) => {
    if (message.author.bot) return;
    if (!message.guild) return; // alleen in servers, niet in DMs

    if (RESTRICT_TO_ALLOWED_USERS && !ALLOWED_USER_IDS.includes(message.author.id)) {
      return;
    }

    const guild = message.guild;
    const inhoud = message.content.trim();
    const kleinInhoud = inhoud.toLowerCase();

    // ===== .resetbericht <tekst> =====
    if (kleinInhoud.startsWith(".resetbericht")) {
      const tekst = inhoud.slice(".resetbericht".length).trim();
      if (!tekst) {
        return antwoordKort(message, "❌ Gebruik: `.resetbericht <tekst>` — bijvoorbeeld `.resetbericht Welkom terug!`");
      }
      const s = getInstellingen(guild.id);
      s.bericht = tekst;
      return antwoordKort(message, `✅ Reset-bericht ingesteld op:\n> ${tekst}`);
    }

    // ===== .resetkanalen <aantal> =====
    if (kleinInhoud.startsWith(".resetkanalen")) {
      const deel = inhoud.slice(".resetkanalen".length).trim();
      const aantal = parseInt(deel, 10);
      if (!Number.isInteger(aantal) || aantal < 1 || aantal > MAX_AANTAL_KANALEN) {
        return antwoordKort(message, `❌ Gebruik: \`.resetkanalen <aantal>\` (1 t/m ${MAX_AANTAL_KANALEN})`);
      }
      const s = getInstellingen(guild.id);
      s.aantalKanalen = aantal;
      return antwoordKort(message, `✅ Er worden voortaan **${aantal}** kanalen aangemaakt bij \`.reset\`.`);
    }

    // ===== .resetkanaalnaam <naam> =====
    if (kleinInhoud.startsWith(".resetkanaalnaam")) {
      const naam = inhoud.slice(".resetkanaalnaam".length).trim();
      if (!naam) {
        return antwoordKort(message, "❌ Gebruik: `.resetkanaalnaam <naam>` — bijvoorbeeld `.resetkanaalnaam welkom`");
      }
      const s = getInstellingen(guild.id);
      s.kanaalNaam = naam.toLowerCase().replace(/\s+/g, "-");
      return antwoordKort(message, `✅ Nieuwe kanalen heten voortaan \`#${s.kanaalNaam}\` (bij meerdere: met een nummer erachter).`);
    }

    // ===== .resetinfo =====
    if (kleinInhoud === ".resetinfo") {
      const s = getInstellingen(guild.id);
      return antwoordKort(
        message,
        `**Huidige .reset instellingen voor deze server:**\n` +
          `• Bericht: ${s.bericht ? `\n> ${s.bericht}` : "*(geen bericht)*"}\n` +
          `• Aantal kanalen: **${s.aantalKanalen}**\n` +
          `• Kanaalnaam: \`#${s.kanaalNaam}\`\n\n` +
          `Aanpassen met \`.resetbericht\`, \`.resetkanalen <aantal>\`, \`.resetkanaalnaam <naam>\`.`
      );
    }

    // ===== .reset =====
    if (kleinInhoud !== TRIGGER) return;

    // Bericht van de gebruiker verwijderen — niets zichtbaars in de server behalve het eindresultaat.
    try {
      await message.delete();
    } catch (err) {
      console.error("[reset] Kon trigger-bericht niet verwijderen:", err.message);
    }

    console.log(`[reset] getriggerd door ${message.author.tag} in server "${guild.name}" (${guild.id})`);

    const s = getInstellingen(guild.id);

    let result;
    try {
      result = await performFullReset(guild, s);
    } catch (err) {
      console.error(`[reset] Mislukt in server "${guild.name}":`, err);
      await sendDM(
        message.author,
        `❌ Reset in **${guild.name}** is mislukt: ${err.message || "onbekende fout"}`
      );
      return;
    }

    // Samenvatting ALLEEN naar de uitvoerder, nooit (extra) in de server zelf.
    await sendDM(
      message.author,
      `✅ Reset voltooid in **${guild.name}**\n` +
        `• ${result.channelsDeleted} kanalen/categorieën verwijderd\n` +
        `• ${result.rolesDeleted} rollen verwijderd${
          result.rolesSkipped ? ` (${result.rolesSkipped} overgeslagen, stonden gelijk/hoger dan de bot)` : ""
        }\n` +
        `• ${result.channelsCreated} nieuw(e) kanaal/kanalen aangemaakt (\`#${s.kanaalNaam}\`)`
    );
  });
}

// Kort antwoord in het kanaal zelf (bijv. bevestiging van een instel-commando).
// Wordt na een paar seconden automatisch weer verwijderd, zodat het kanaal leeg blijft.
async function antwoordKort(message, tekst) {
  try {
    const bericht = await message.reply({ content: tekst, allowedMentions: { parse: [] } });
    setTimeout(() => {
      message.delete().catch(() => {});
      bericht.delete().catch(() => {});
    }, 8000);
  } catch (err) {
    console.error("[reset] Kon antwoord niet versturen:", err.message);
  }
}

async function sendDM(user, content) {
  try {
    await user.send(content);
  } catch (err) {
    console.error(`[reset] Kon geen DM sturen naar ${user.tag}:`, err.message);
  }
}

async function performFullReset(guild, s) {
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

  // --- 3. Kanalen aanmaken (aantal + naam + bericht volgens de instellingen) ---
  const aantal = s.aantalKanalen || 1;
  const basisNaam = s.kanaalNaam || "reset";
  const bericht = s.bericht;

  const nieuweKanalen = await Promise.allSettled(
    Array.from({ length: aantal }, (_, i) => {
      const naam = aantal === 1 ? basisNaam : `${basisNaam}-${i + 1}`;
      return guild.channels.create({
        name: naam,
        type: ChannelType.GuildText,
        reason: ".reset commando",
      });
    })
  );

  let channelsCreated = 0;
  for (const r of nieuweKanalen) {
    if (r.status === "fulfilled") {
      channelsCreated++;
      if (bericht) {
        try {
          await r.value.send(bericht);
        } catch (err) {
          console.error(`[reset] Kon bericht niet sturen in "${r.value.name}":`, err.message);
        }
      }
    } else {
      console.error("[reset] Kon een nieuw kanaal niet aanmaken:", r.reason?.message);
    }
  }

  console.log(`[reset] Voltooid in "${guild.name}". ${channelsCreated} kanaal/kanalen aangemaakt (basis: "${basisNaam}").`);

  return { channelsDeleted, rolesDeleted, rolesSkipped, channelsCreated };
}
