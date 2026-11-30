import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } from "discord.js";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// ====== INSTELLEN ======
const KLEUR = 0x00bfff;          // kleur van de embeds
const BANNER_URL = "https://raw.githubusercontent.com/tssss2222/ts-services-verify/main/ts-services-kerst-banner.gif"; // banner onder de giveaway ("" = geen banner)
const TITEL_EMOJI = "<:emoji_2:1573846052879212544>";   // emoji voor de titel
const CMD_START = "!giveaway";   // !giveaway 24h 1 Gratis Small Custom Bot
const CMD_EINDE = "!gend";       // !gend <berichtId>     (nu beëindigen)
const CMD_REROLL = "!reroll";    // !reroll <berichtId>   (nieuwe winnaar kiezen)
const MAX_WINNAARS = 20;
const MIN_DUUR_MS = 60_000;              // minimaal 1 minuut
const MAX_DUUR_MS = 30 * 86_400_000;     // maximaal 30 dagen
const BEWAAR_DAGEN = 14;                 // afgelopen giveaways blijven zo lang bewaard (voor !reroll)
// =======================

const CHECK_MS = 15_000;
const BESTAND = fileURLToPath(new URL("giveaways.json", import.meta.url));
// optioneel: bewaren in Upstash (blijft bestaan bij herstart/deploy). Werkt met UPSTASH_URL + UPSTASH_TOKEN
// (zoals bij jou op Render) of met UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN.
const UP_URL_RAW = (process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_URL || "").trim().replace(/\/+$/, "");
const UP_URL = UP_URL_RAW.startsWith("http") ? UP_URL_RAW : "";
const UP_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_TOKEN || "").trim();
const UP_KEY = "ts_giveaways";

const EENHEID = { m: 60_000, u: 3_600_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
const parseDuur = (t) => {
  const m = /^(\d+)([muhdw])$/i.exec(t || "");
  return m ? Number(m[1]) * EENHEID[m[2].toLowerCase()] : null;
};
const unix = (ms) => Math.floor(ms / 1000);
const mentions = (ids) => ids.map((id) => `<@${id}>`).join(", ");

// ----- opmaak -----
const metBanner = (embed) => {
  if (BANNER_URL) embed.setImage(BANNER_URL);
  return embed;
};

const lopendEmbed = (g) =>
  metBanner(
new EmbedBuilder()
  .setColor(KLEUR)
  .setTitle(`${TITEL_EMOJI} GIVEAWAY`)
  .setDescription(
    `Doe mee aan de giveaway van **TS SERVICES** en maak kans op een mooie prijs!\n\n` +
    `Klik hieronder op **Meedoen** om deel te nemen.`
  )
  .addFields(
    {
      name: "🎁 Prijs",
      value: `\`${g.prijs}\``,
      inline: true
    },
    {
      name: "🏆 Winnaars",
      value: `\`${g.winnaars}\``,
      inline: true
    },
    {
      name: "⏰ Eindigt",
      value: `<t:${unix(g.eindigt)}:R>\n<t:${unix(g.eindigt)}:f>`,
      inline: false
    },
    {
      name: "👤 Gehost door",
      value: `<@${g.host}>`,
      inline: false
    }
  )
  .setFooter({
    text: "TS SERVICES • Veel succes iedereen!"
  })
  .setTimestamp();

const eindEmbed = (g) =>
  metBanner(
    new EmbedBuilder()
      .setColor(KLEUR)
      .setTitle(`${TITEL_EMOJI} Giveaway beëindigd`)
      .setDescription(
        `> Deze giveaway is afgelopen. Bedankt voor het meedoen!\n\n` +
          `🎁 **Prijs**\n${g.prijs}\n\n` +
          `🏆 **${g.winnaarIds.length === 1 ? "Winnaar" : "Winnaars"}**\n${g.winnaarIds.length ? mentions(g.winnaarIds) : "Geen geldige deelnemers"}\n\n` +
          `👥 **Deelnemers:** ${g.deelnemers.length}\n` +
          `👤 **Gehost door:** <@${g.host}>`
      )
  );

// bericht met ping + mooie embed voor de winnaar(s)
const winnaarBericht = (prijs, ids, nieuw = false) => ({
  content: `🎉 ${mentions(ids)}`,
  embeds: [
    new EmbedBuilder()
      .setColor(KLEUR)
      .setTitle(nieuw ? "🎉 Nieuwe winnaar!" : "🎉 Gefeliciteerd!")
      .setDescription(
        `${mentions(ids)} ${ids.length === 1 ? "heeft" : "hebben"} **${prijs}** gewonnen!\n\n` +
          `> Maak een ticket aan om je prijs te claimen.`
      ),
  ],
  allowedMentions: { users: ids, repliedUser: false },
});

const knoppen = (g, uit = false) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("g_join")
      .setLabel(uit ? "Beëindigd" : `Meedoen · ${g.deelnemers.length}`)
      .setEmoji("🎉")
      .setStyle(uit ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(uit)
  );

// ----- opslag -----
async function up(cmd) {
  const r = await fetch(UP_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${UP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  return r.json();
}

async function laad() {
  try {
    if (UP_URL && UP_TOKEN) {
      const r = await up(["GET", UP_KEY]);
      return r?.result ? JSON.parse(r.result) : {};
    }
    return JSON.parse(await readFile(BESTAND, "utf8"));
  } catch {
    return {};
  }
}

async function opslaan(data) {
  const tekst = JSON.stringify(data);
  if (UP_URL && UP_TOKEN) await up(["SET", UP_KEY, tekst]);
  else await writeFile(BESTAND, tekst, "utf8");
}

export default function setupGiveaway(client) {
  let state = {}; // berichtId -> giveaway
  const bezig = new Set();

  // schrijven gaat altijd één voor één, zodat opslaan niet door elkaar loopt
  let schrijven = Promise.resolve();
  const bewaar = () => {
    schrijven = schrijven.then(async () => {
      try {
        const grens = Date.now() - BEWAAR_DAGEN * 86_400_000;
        for (const [id, g] of Object.entries(state)) if (g.afgelopen && g.eindigt < grens) delete state[id];
        await opslaan(state);
      } catch (err) {
        console.error("[giveaway] Opslaan mislukt:", err);
      }
    });
    return schrijven;
  };

  // kiest willekeurig winnaars uit de deelnemers die nog in de server zitten
  async function kiesWinnaars(guild, deelnemers, aantal, uitsluiten) {
    const pool = deelnemers.filter((id) => !uitsluiten.includes(id));
    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }
    const winnaars = [];
    for (const id of pool) {
      if (winnaars.length >= aantal) break;
      const member = guild ? await guild.members.fetch(id).catch(() => null) : true;
      if (member) winnaars.push(id);
    }
    return winnaars;
  }

  async function haalBericht(g, id) {
    const kanaal = await client.channels.fetch(g.channelId).catch(() => null);
    return kanaal ? kanaal.messages.fetch(id).catch(() => null) : null;
  }

  async function eindig(id) {
    const g = state[id];
    if (!g || g.afgelopen || bezig.has(id)) return;
    bezig.add(id);
    try {
      const guild = await client.guilds.fetch(g.guildId).catch(() => null);
      const bericht = await haalBericht(g, id);
      g.winnaarIds = await kiesWinnaars(guild, g.deelnemers, g.winnaars, []);
      g.afgelopen = true;
      g.eindigt = Math.min(g.eindigt, Date.now());
      bewaar();

      if (!bericht) return;
      await bericht.edit({ embeds: [eindEmbed(g)], components: [knoppen(g, true)] }).catch(() => {});
      const melding = g.winnaarIds.length
        ? winnaarBericht(g.prijs, g.winnaarIds)
        : { content: `Er waren geen geldige deelnemers, dus er is geen winnaar voor **${g.prijs}**.`, allowedMentions: { parse: [], repliedUser: false } };
      await bericht.reply(melding).catch(() => {});
    } catch (err) {
      console.error("[giveaway] Beëindigen mislukt:", err);
    } finally {
      bezig.delete(id);
    }
  }

  const check = () => {
    for (const [id, g] of Object.entries(state)) {
      if (!g.afgelopen && g.eindigt <= Date.now()) eindig(id);
    }
  };

  client.once("clientReady", async () => {
    state = await laad();
    check();
    setInterval(check, CHECK_MS);
    console.log(
      `[giveaway] Actief (${Object.values(state).filter((g) => !g.afgelopen).length} lopend, opslag: ${UP_URL && UP_TOKEN ? "Upstash" : "bestand"})`
    );
  });

  // ===== commando's =====
  client.on("messageCreate", async (m) => {
    try {
      if (m.author.bot || !m.guild) return;
      const [cmd, ...args] = m.content.trim().split(/\s+/);
      const c = cmd.toLowerCase();
      if (![CMD_START, CMD_EINDE, CMD_REROLL].includes(c)) return;
      if (!m.member?.permissions.has(PermissionFlagsBits.ManageGuild)) return;

      const antwoord = (content) => m.reply({ content, allowedMentions: { repliedUser: false } });

      // !giveaway <duur> <winnaars> <prijs>
      if (c === CMD_START) {
        const duur = parseDuur(args[0]);
        const winnaars = parseInt(args[1], 10);
        const prijs = args.slice(2).join(" ").trim();
        if (!duur || !(winnaars >= 1) || !prijs) {
          return antwoord(
            `**Zo gebruik je het:**\n> \`${CMD_START} <duur> <winnaars> <prijs>\`\n> Bijvoorbeeld: \`${CMD_START} 24h 1 Gratis Small Custom Bot\`\n> Duur: \`30m\`, \`2h\`, \`1d\` of \`1w\``
          );
        }
        if (duur < MIN_DUUR_MS || duur > MAX_DUUR_MS) return antwoord("De duur moet tussen 1 minuut en 30 dagen liggen.");
        if (winnaars > MAX_WINNAARS) return antwoord(`Je kunt maximaal ${MAX_WINNAARS} winnaars kiezen.`);
        if (prijs.length > 200) return antwoord("De prijs mag maximaal 200 tekens zijn.");

        const g = {
          guildId: m.guild.id,
          channelId: m.channel.id,
          host: m.author.id,
          prijs,
          winnaars,
          eindigt: Date.now() + duur,
          deelnemers: [],
          afgelopen: false,
          winnaarIds: [],
        };
        const bericht = await m.channel.send({ embeds: [lopendEmbed(g)], components: [knoppen(g)] });
        state[bericht.id] = g;
        bewaar();
        m.delete().catch(() => {});
        return;
      }

      // !gend <berichtId>
      if (c === CMD_EINDE) {
        const g = state[args[0]];
        if (!g || g.afgelopen) return antwoord("Geen lopende giveaway gevonden met dat bericht-ID.");
        await eindig(args[0]);
        m.delete().catch(() => {});
        return;
      }

      // !reroll <berichtId>
      if (c === CMD_REROLL) {
        const g = state[args[0]];
        if (!g || !g.afgelopen) return antwoord("Geen beëindigde giveaway gevonden met dat bericht-ID.");
        const guild = await client.guilds.fetch(g.guildId).catch(() => null);
        const nieuw = await kiesWinnaars(guild, g.deelnemers, 1, g.winnaarIds);
        if (!nieuw.length) return antwoord("Er zijn geen andere deelnemers meer over.");
        g.winnaarIds.push(...nieuw);
        bewaar();
        m.delete().catch(() => {});
        const bericht = await haalBericht(g, args[0]);
        const melding = winnaarBericht(g.prijs, nieuw, true);
        if (bericht) {
          await bericht.edit({ embeds: [eindEmbed(g)] }).catch(() => {});
          await bericht.reply(melding).catch(() => {});
        } else {
          await m.channel.send(melding);
        }
      }
    } catch (err) {
      console.error("[giveaway] Commando mislukt:", err);
    }
  });

  // ===== knoppen =====
  client.on("interactionCreate", async (i) => {
    try {
      if (!i.isButton()) return;

      // meedoen
      if (i.customId === "g_join") {
        const g = state[i.message.id];
        if (!g || g.afgelopen) {
          return i.reply({ content: "Deze giveaway is afgelopen.", ephemeral: true });
        }
        if (g.deelnemers.includes(i.user.id)) {
          const rij = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`g_leave_${i.message.id}`).setLabel("Niet meer meedoen").setStyle(ButtonStyle.Danger)
          );
          return i.reply({
            content: "**Je doet al mee.**\n> Succes! Wil je toch niet meer meedoen? Klik hieronder.",
            components: [rij],
            ephemeral: true,
          });
        }
        g.deelnemers.push(i.user.id);
        bewaar();
        await i.update({ components: [knoppen(g)] });
        await i.followUp({ content: "**Je doet mee!**\n> Veel succes.", ephemeral: true });
        return;
      }

      // niet meer meedoen
      if (i.customId.startsWith("g_leave_")) {
        const id = i.customId.slice("g_leave_".length);
        const g = state[id];
        if (!g || g.afgelopen) return i.update({ content: "Deze giveaway is afgelopen.", components: [] });
        g.deelnemers = g.deelnemers.filter((x) => x !== i.user.id);
        bewaar();
        const bericht = await haalBericht(g, id);
        await bericht?.edit({ components: [knoppen(g)] }).catch(() => {});
        return i.update({ content: "Je doet niet meer mee.", components: [] });
      }
    } catch (err) {
      console.error("[giveaway] Knop mislukt:", err);
    }
  });
}
