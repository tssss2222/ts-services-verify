import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { isStaff } from "./staff.js";

/* ============================================================
 *  INSTELLINGEN
 * ============================================================ */

const MINUUT = 60_000;
const UUR = 60 * MINUUT;
const DAG = 24 * UUR;

const KLEUR = 0x00bfff;
const BANNER_URL = "https://raw.githubusercontent.com/tssss2222/ts-services-verify/main/ts-services-kerst-banner.gif"; // "" = geen banner

const CMD = {
  start: "!giveaway", // !giveaway 24h 1 Gratis Small Custom Bot
  einde: "!gend", //     !gend <berichtId>    (nu beëindigen)
  reroll: "!reroll", //  !reroll <berichtId> [winnaarNummer]  (opnieuw loten, bij meerdere winnaars: welk nummer)
};

const MAX_WINNAARS = 20;
const MAX_PRIJS_TEKENS = 200;
const MIN_DUUR_MS = MINUUT;
const MAX_DUUR_MS = 30 * DAG;
const BEWAAR_DAGEN = 14; // afgelopen giveaways blijven zo lang bewaard (voor !reroll)
const CHECK_MS = 15_000;

const LOG_KANAAL_ID = "1577085368887676938"; // hier komt de log (joins, leaves, start, einde, reroll)
const LOG_KLEUR = { start: KLEUR, join: 0x57f287, leave: 0xed4245, einde: 0xfee75c, reroll: 0xfee75c };

/* ============================================================
 *  HULPFUNCTIES
 * ============================================================ */

const EENHEID = { m: MINUUT, u: UUR, h: UUR, d: DAG, w: 7 * DAG };

// Ondersteunt losse duren (5h, 90m, 2d) én combinaties (1d12h, 2h30m).
const parseDuur = (tekst) => {
  if (!tekst || !/^(\d+[muhdw])+$/i.test(tekst)) return null;
  let totaal = 0;
  for (const [, getal, eenheid] of tekst.matchAll(/(\d+)([muhdw])/gi)) {
    totaal += Number(getal) * EENHEID[eenheid.toLowerCase()];
  }
  return totaal || null;
};

const unix = (ms) => Math.floor(ms / 1000);
const mentions = (ids) => ids.map((id) => `<@${id}>`).join(", ");
const quote = (...regels) => regels.map((r) => `> ${r}`).join("\n");

/* ============================================================
 *  OPSLAG  (Upstash als die is ingesteld, anders een JSON-bestand)
 * ============================================================ */

const BESTAND = fileURLToPath(new URL("giveaways.json", import.meta.url));

const UP_URL_RAW = (process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_URL || "").trim().replace(/\/+$/, "");
const UP_URL = UP_URL_RAW.startsWith("http") ? UP_URL_RAW : "";
const UP_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.UPSTASH_TOKEN || "").trim();
const UP_KEY = "ts_giveaways";
const GEBRUIK_UPSTASH = Boolean(UP_URL && UP_TOKEN);

const upstash = async (commando) => {
  const res = await fetch(UP_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${UP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(commando),
  });
  return res.json();
};

async function laad() {
  try {
    if (GEBRUIK_UPSTASH) {
      const res = await upstash(["GET", UP_KEY]);
      return res?.result ? JSON.parse(res.result) : {};
    }
    return JSON.parse(await readFile(BESTAND, "utf8"));
  } catch {
    return {};
  }
}

async function opslaan(data) {
  const tekst = JSON.stringify(data);
  if (GEBRUIK_UPSTASH) await upstash(["SET", UP_KEY, tekst]);
  else await writeFile(BESTAND, tekst, "utf8");
}

/* ============================================================
 *  OPMAAK
 * ============================================================ */

// De grote titel staat als "# kop" in de beschrijving.
const basisEmbed = () => {
  const embed = new EmbedBuilder().setColor(KLEUR);
  if (BANNER_URL) embed.setImage(BANNER_URL);
  return embed;
};

const lopendEmbed = (g, guild) =>
  basisEmbed(guild).setDescription(
    [
      `# GIVEAWAY GESTART`,
      `> Klik op de knop hieronder om mee te doen!`,
      `🎁 **${g.prijs}**`,
      `⏰ Eindigt <t:${unix(g.eindigt)}:R>`,
      `🏆 ${g.winnaars} ${g.winnaars === 1 ? "winnaar" : "winnaars"} · 👤 <@${g.host}>`,
    ].join("\n")
  );

const eindEmbed = (g, guild) =>
  basisEmbed(guild).setDescription(
    [
      `# GIVEAWAY BEËINDIGD`,
      `> Deze giveaway is afgelopen. Bedankt voor het meedoen!`,
      `🎁 **${g.prijs}**`,
      `🏆 ${g.winnaarIds.length ? mentions(g.winnaarIds) : "Geen geldige deelnemers"}`,
      `👥 ${g.deelnemers.length} deelnemers · 👤 <@${g.host}>`,
    ].join("\n")
  );

const winnaarBericht = (prijs, ids, nieuw = false) => ({
  content:
    `🎉 ${nieuw ? "Nieuwe winnaar: " : ""}${mentions(ids)} ${ids.length === 1 ? "wint" : "winnen"} **${prijs}**!\n` +
    `> Maak een ticket aan om te claimen.`,
  allowedMentions: { users: ids, repliedUser: false },
});

const geenWinnaarBericht = (prijs) => ({
  content: `Er waren geen geldige deelnemers, dus er is geen winnaar voor **${prijs}**.`,
  allowedMentions: { parse: [], repliedUser: false },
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

const verlaatKnop = (berichtId) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`g_leave_${berichtId}`).setLabel("Niet meer meedoen").setStyle(ButtonStyle.Danger)
  );

const GEBRUIK_TEKST =
  "**Zo gebruik je het:**\n" +
  quote(
    `\`${CMD.start} <duur> <winnaars> <prijs>\``,
    `Bijvoorbeeld: \`${CMD.start} 24h 1 Gratis Small Custom Bot\``,
    "Duur: `30m`, `5h`, `1d` of `1w` (combineren kan ook, bijv. `1d12h` of `2h30m`)"
  );

/* ============================================================
 *  GIVEAWAY SYSTEEM
 * ============================================================ */

export default function setupGiveaway(client) {
  let state = {}; // berichtId -> giveaway
  const bezig = new Set();

  // Schrijven gebeurt altijd één voor één, zodat opslaan niet door elkaar loopt.
  let schrijven = Promise.resolve();
  const bewaar = () => {
    schrijven = schrijven.then(async () => {
      try {
        const grens = Date.now() - BEWAAR_DAGEN * DAG;
        for (const [id, g] of Object.entries(state)) {
          if (g.afgelopen && g.eindigt < grens) delete state[id];
        }
        await opslaan(state);
      } catch (err) {
        console.error("[giveaway] Opslaan mislukt:", err);
      }
    });
    return schrijven;
  };

  const haalGuild = (id) => client.guilds.fetch(id).catch(() => null);

  // ----- log -----
  const link = (g, id) => `[${g.prijs}](https://discord.com/channels/${g.guildId}/${g.channelId}/${id})`;

  const log = async (type, tekst) => {
    try {
      const kanaal = await client.channels.fetch(LOG_KANAAL_ID).catch(() => null);
      await kanaal?.send({
        embeds: [new EmbedBuilder().setColor(LOG_KLEUR[type]).setDescription(tekst).setTimestamp()],
        allowedMentions: { parse: [] },
      });
    } catch (err) {
      console.error("[giveaway] Log mislukt:", err);
    }
  };

  async function haalBericht(g, id) {
    const kanaal = await client.channels.fetch(g.channelId).catch(() => null);
    return kanaal ? kanaal.messages.fetch(id).catch(() => null) : null;
  }

  // Kiest willekeurig winnaars uit deelnemers die nog in de server zitten.
  async function kiesWinnaars(guild, deelnemers, aantal, uitsluiten = []) {
    const pool = deelnemers.filter((id) => !uitsluiten.includes(id));

    for (let k = pool.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }

    const winnaars = [];
    for (const id of pool) {
      if (winnaars.length >= aantal) break;
      const aanwezig = guild ? await guild.members.fetch(id).catch(() => null) : true;
      if (aanwezig) winnaars.push(id);
    }
    return winnaars;
  }

  async function eindig(id, doorId = null) {
    const g = state[id];
    if (!g || g.afgelopen || bezig.has(id)) return;

    bezig.add(id);
    try {
      const [guild, bericht] = await Promise.all([haalGuild(g.guildId), haalBericht(g, id)]);

      g.winnaarIds = await kiesWinnaars(guild, g.deelnemers, g.winnaars);
      g.afgelopen = true;
      g.eindigt = Math.min(g.eindigt, Date.now());
      bewaar();
      log(
        "einde",
        `🏁 ${link(g, id)} ${doorId ? `beëindigd door <@${doorId}>` : "is afgelopen"}\n` +
          `👥 ${g.deelnemers.length} deelnemers · 🏆 ${g.winnaarIds.length ? mentions(g.winnaarIds) : "geen winnaar"}`
      );

      if (!bericht) return;
      await bericht.edit({ embeds: [eindEmbed(g, guild)], components: [knoppen(g, true)] }).catch(() => {});
      await bericht
        .reply(g.winnaarIds.length ? winnaarBericht(g.prijs, g.winnaarIds) : geenWinnaarBericht(g.prijs))
        .catch(() => {});
    } catch (err) {
      console.error("[giveaway] Beëindigen mislukt:", err);
    } finally {
      bezig.delete(id);
    }
  }

  const check = () => {
    const nu = Date.now();
    for (const [id, g] of Object.entries(state)) {
      if (!g.afgelopen && g.eindigt <= nu) eindig(id);
    }
  };

  /* ---------- opstarten ---------- */

  client.once("clientReady", async () => {
    state = await laad();
    check();
    setInterval(check, CHECK_MS);

    const lopend = Object.values(state).filter((g) => !g.afgelopen).length;
    console.log(`[giveaway] Actief (${lopend} lopend, opslag: ${GEBRUIK_UPSTASH ? "Upstash" : "bestand"})`);
  });

  /* ---------- commando's ---------- */

  // !giveaway <duur> <winnaars> <prijs>
  async function start({ m, args, antwoord }) {
    const duur = parseDuur(args[0]);
    const winnaars = parseInt(args[1], 10);
    const prijs = args.slice(2).join(" ").trim();

    if (!duur || !(winnaars >= 1) || !prijs) return antwoord(GEBRUIK_TEKST);
    if (duur < MIN_DUUR_MS || duur > MAX_DUUR_MS) return antwoord("De duur moet tussen 1 minuut en 30 dagen liggen.");
    if (winnaars > MAX_WINNAARS) return antwoord(`Je kunt maximaal ${MAX_WINNAARS} winnaars kiezen.`);
    if (prijs.length > MAX_PRIJS_TEKENS) return antwoord(`De prijs mag maximaal ${MAX_PRIJS_TEKENS} tekens zijn.`);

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

    const bericht = await m.channel.send({ embeds: [lopendEmbed(g, m.guild)], components: [knoppen(g)] });
    state[bericht.id] = g;
    bewaar();
    log(
      "start",
      `🎁 ${link(g, bericht.id)} gestart door <@${m.author.id}> in <#${m.channel.id}>\n` +
        `🏆 ${g.winnaars} ${g.winnaars === 1 ? "winnaar" : "winnaars"} · ⏰ eindigt <t:${unix(g.eindigt)}:R>`
    );
    m.delete().catch(() => {});
  }

  // !gend <berichtId>
  async function beeindig({ m, args, antwoord }) {
    const g = state[args[0]];
    if (!g || g.afgelopen) return antwoord("Geen lopende giveaway gevonden met dat bericht-ID.");

    await eindig(args[0], m.author.id);
    m.delete().catch(() => {});
  }

  // !reroll <berichtId> [winnaarNummer]
  async function reroll({ m, args, antwoord }) {
    const [berichtId, nummerTekst] = args;
    const g = state[berichtId];
    if (!g || !g.afgelopen) return antwoord("Geen beëindigde giveaway gevonden met dat bericht-ID.");
    if (!g.winnaarIds.length) return antwoord("Deze giveaway had geen winnaars om te rerollen.");

    // Bij meerdere winnaars moet je aangeven welke je wilt vervangen.
    let index = 0;
    if (g.winnaarIds.length > 1) {
      const nummer = parseInt(nummerTekst, 10);
      if (!nummer || nummer < 1 || nummer > g.winnaarIds.length) {
        const lijst = g.winnaarIds.map((wid, i) => `${i + 1}. <@${wid}>`).join("\n");
        return antwoord(
          `Deze giveaway heeft meerdere winnaars:\n${lijst}\n\n` +
            `Geef aan welke je wilt rerollen: \`${CMD.reroll} ${berichtId} <nummer>\``
        );
      }
      index = nummer - 1;
    }

    const guild = await haalGuild(g.guildId);
    const oudeWinnaar = g.winnaarIds[index];
    const nieuw = await kiesWinnaars(guild, g.deelnemers, 1, g.winnaarIds);
    if (!nieuw.length) return antwoord("Er zijn geen andere deelnemers meer over.");

    g.winnaarIds[index] = nieuw[0];
    bewaar();
    log(
      "reroll",
      `🔄 ${link(g, berichtId)} reroll door <@${m.author.id}>\n` +
        `🏆 Winnaar ${index + 1} vervangen: ${mentions([oudeWinnaar])} → ${mentions(nieuw)}`
    );
    m.delete().catch(() => {});

    const melding = winnaarBericht(g.prijs, nieuw, true);
    const bericht = await haalBericht(g, berichtId);

    if (!bericht) return m.channel.send(melding);
    await bericht.edit({ embeds: [eindEmbed(g, guild)] }).catch(() => {});
    await bericht.reply(melding).catch(() => {});
  }

  const commandos = new Map([
    [CMD.start, start],
    [CMD.einde, beeindig],
    [CMD.reroll, reroll],
  ]);

  client.on("messageCreate", async (m) => {
    try {
      if (m.author.bot || !m.guild) return;

      const [cmd, ...args] = m.content.trim().split(/\s+/);
      const uitvoeren = commandos.get(cmd.toLowerCase());
      if (!uitvoeren) return;
      if (!isStaff(m.member)) return; // alle staff en eigenaars (zie staff.js)

      const antwoord = (content) => m.reply({ content, allowedMentions: { repliedUser: false } });
      await uitvoeren({ m, args, antwoord });
    } catch (err) {
      console.error("[giveaway] Commando mislukt:", err);
    }
  });

  /* ---------- knoppen ---------- */

  async function meedoen(i) {
    const g = state[i.message.id];
    if (!g || g.afgelopen) return i.reply({ content: "Deze giveaway is afgelopen.", ephemeral: true });

    if (g.deelnemers.includes(i.user.id)) {
      return i.reply({
        content: "**Je doet al mee.**\n" + quote("Succes! Wil je toch niet meer meedoen? Klik hieronder."),
        components: [verlaatKnop(i.message.id)],
        ephemeral: true,
      });
    }

    g.deelnemers.push(i.user.id);
    bewaar();
    log("join", `✅ <@${i.user.id}> doet mee aan ${link(g, i.message.id)} · 👥 ${g.deelnemers.length}`);
    await i.update({ components: [knoppen(g)] });
    await i.followUp({ content: "**Je doet mee!**\n" + quote("Veel succes."), ephemeral: true });
  }

  async function nietMeerMeedoen(i) {
    const id = i.customId.slice("g_leave_".length);
    const g = state[id];
    if (!g || g.afgelopen) return i.update({ content: "Deze giveaway is afgelopen.", components: [] });

    g.deelnemers = g.deelnemers.filter((x) => x !== i.user.id);
    bewaar();
    log("leave", `❌ <@${i.user.id}> doet niet meer mee aan ${link(g, id)} · 👥 ${g.deelnemers.length}`);

    const bericht = await haalBericht(g, id);
    await bericht?.edit({ components: [knoppen(g)] }).catch(() => {});
    return i.update({ content: "Je doet niet meer mee.", components: [] });
  }

  client.on("interactionCreate", async (i) => {
    try {
      if (!i.isButton()) return;
      if (i.customId === "g_join") return await meedoen(i);
      if (i.customId.startsWith("g_leave_")) return await nietMeerMeedoen(i);
    } catch (err) {
      console.error("[giveaway] Knop mislukt:", err);
    }
  });
}
