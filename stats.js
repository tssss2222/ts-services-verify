import { EmbedBuilder } from "discord.js";

// ====== INSTELLEN ======
const STATS_CHANNEL = "1576981491991449818";    // kanaal waar de statistieken in komen
const LOG_CHANNEL = "1574186411270082680";      // logs van gesloten tickets
const REVIEWS_CHANNEL = "1574521795367665664";  // reviews
const TICKET_CATEGORY = "1574183173259005952";  // categorie met de tickets
const UPDATE_MINUTEN = 10;                      // hoe vaak de cijfers worden bijgewerkt
// =======================

const MAX_BERICHTEN = 5000; // maximaal aantal berichten dat per kanaal wordt doorlopen
const TZ = "Europe/Amsterdam";

// ----- hulpfuncties -----
const dagKey = (d) => d.toLocaleDateString("sv-SE", { timeZone: TZ }); // JJJJ-MM-DD
const dagNaam = (d) =>
  d.toLocaleDateString("nl-NL", { timeZone: TZ, weekday: "short" }).replace(".", "").slice(0, 2);
const balk = (n, max, breedte = 14) => {
  const vol = max ? Math.round((n / max) * breedte) : 0;
  return "█".repeat(vol) + "░".repeat(breedte - vol);
};
const proc = (n, totaal) => (totaal ? `${Math.round((n / totaal) * 100)}%` : "0%");
const komma = (n, d = 1) => n.toFixed(d).replace(".", ",");
const blok = (regels) => "```\n" + regels.join("\n") + "\n```";
const rij = (label, waarde, breedte = 10) => `${label.padEnd(breedte)}${waarde}`;
const SPARK = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

async function alleBerichten(channel) {
  const alle = [];
  let before;
  while (alle.length < MAX_BERICHTEN) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (!batch.size) break;
    alle.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return alle;
}

export default function setupStats(client) {
  // Hoeveel open tickets wachten nog op een behandelaar?
  async function ticketStatus(tickets) {
    let wachtend = 0;
    let bezig = 0;
    await Promise.all(
      tickets.map(async (c) => {
        const msgs = await c.messages.fetch({ limit: 100 }).catch(() => null);
        const embed = msgs?.find(
          (m) =>
            m.author.id === client.user.id &&
            m.embeds[0]?.fields?.some((f) => f.name === "Behandeld door")
        )?.embeds[0];
        const waarde = embed?.fields.find((f) => f.name === "Behandeld door")?.value || "<@"; // niet gevonden = in gesprek
        if (waarde.includes("<@")) bezig++;
        else wachtend++;
      })
    );
    return { wachtend, bezig };
  }

  async function bouwEmbed(guild) {
    const nu = new Date();
    const vandaag = dagKey(nu);

    // ===== Bestellingen (uit de logs van gesloten tickets) =====
    const logKanaal = await client.channels.fetch(LOG_CHANNEL);
    const logs = (await alleBerichten(logKanaal)).filter(
      (m) => m.author.id === client.user.id && m.embeds[0]?.title === "Ticket gesloten"
    );
    const totaal = logs.length;

    const dagen = []; // laatste 7 dagen, oudste eerst
    for (let k = 6; k >= 0; k--) {
      const d = new Date(nu.getTime() - k * 86_400_000);
      dagen.push({ key: dagKey(d), label: dagNaam(d), aantal: 0 });
    }
    let dezeMaand = 0;
    const diensten = new Map();
    for (const m of logs) {
      const key = dagKey(m.createdAt);
      if (key.slice(0, 7) === vandaag.slice(0, 7)) dezeMaand++;
      const dag = dagen.find((x) => x.key === key);
      if (dag) dag.aantal++;
      const dienst = m.embeds[0].fields?.find((f) => f.name === "Dienst")?.value;
      if (dienst && dienst !== "-") diensten.set(dienst, (diensten.get(dienst) || 0) + 1);
    }
    const laatste7 = dagen.reduce((a, b) => a + b.aantal, 0);
    const vandaagAantal = dagen[dagen.length - 1].aantal;

    // ===== Reviews =====
    const reviewKanaal = await client.channels.fetch(REVIEWS_CHANNEL);
    const scores = (await alleBerichten(reviewKanaal))
      .filter((m) => m.author.id === client.user.id && m.embeds[0]?.title === "Nieuwe review")
      .map((m) => parseInt(m.embeds[0].description?.match(/(\d)\/5/)?.[1], 10))
      .filter((n) => n >= 1 && n <= 5);
    const verdeling = [0, 0, 0, 0, 0, 0]; // index = aantal sterren
    for (const s of scores) verdeling[s]++;
    const gemiddeld = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    const tevreden = verdeling[4] + verdeling[5];

    // ===== Tickets =====
    await guild.channels.fetch();
    const open = guild.channels.cache.filter(
      (c) => c.parentId === TICKET_CATEGORY && c.topic?.startsWith("ticket:")
    );
    const { wachtend, bezig } = await ticketStatus([...open.values()]);

    // ===== Opmaak =====
    const maxVerdeling = Math.max(...verdeling.slice(1));
    const verdelingRegels = scores.length
      ? [5, 4, 3, 2, 1].map(
          (s) => `${s} ★  ${balk(verdeling[s], maxVerdeling)}  ${String(verdeling[s]).padStart(3)}  ${proc(verdeling[s], scores.length).padStart(4)}`
        )
      : ["Nog geen reviews ontvangen."];

    const maxDag = Math.max(...dagen.map((d) => d.aantal));
    const spark = dagen
      .map((d) => {
        const teken = maxDag ? SPARK[Math.min(7, Math.round((d.aantal / maxDag) * 7))] : SPARK[0];
        return teken + teken;
      })
      .join(" ");
    const sparkRegels = [
      spark,
      dagen.map((d) => d.label).join(" "),
      dagen.map((d) => String(d.aantal).padStart(2)).join(" "),
    ];

    const topDiensten = [...diensten.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const maxDienst = topDiensten[0]?.[1] || 0;
    const dienstRegels = topDiensten.length
      ? topDiensten.map(
          ([naam, n], i) => `${i + 1}. ${naam.slice(0, 22).padEnd(22)} ${balk(n, maxDienst, 8)} ${String(n).padStart(3)}`
        )
      : ["Nog geen voltooide bestellingen."];

    const boost = `${guild.premiumTier} (${guild.premiumSubscriptionCount ?? 0} boosts)`;
    const ping = client.ws.ping >= 0 ? `${Math.round(client.ws.ping)} ms` : "n.v.t.";
    const opSinds = Math.floor((Date.now() - (client.uptime ?? 0)) / 1000);

    const embed = new EmbedBuilder()
      .setColor(0x00bfff)
      .setAuthor({ name: "TS SERVICES", iconURL: guild.iconURL() ?? undefined })
      .setTitle("Statistieken & prestaties")
      .setDescription(
        `**Live overzicht van onze dienstverlening**\n` +
          `> Alle cijfers worden automatisch berekend uit onze tickets en reviews.\n` +
          `> Het overzicht wordt elke ${UPDATE_MINUTEN} minuten bijgewerkt.`
      )
      .addFields(
        {
          name: "Bestellingen",
          value: blok([
            rij("Totaal", totaal),
            rij("Maand", dezeMaand),
            rij("7 dagen", laatste7),
            rij("Vandaag", vandaagAantal),
          ]),
          inline: true,
        },
        {
          name: "Tickets",
          value: blok([
            rij("Open", open.size),
            rij("Wachtend", wachtend),
            rij("Bezig", bezig),
            rij("Gesloten", totaal),
          ]),
          inline: true,
        },
        {
          name: "Beoordelingen",
          value: blok([
            rij("Score", gemiddeld ? `${komma(gemiddeld)}/5` : "-"),
            rij("Reviews", scores.length),
            rij("Tevreden", scores.length ? proc(tevreden, scores.length) : "-"),
            rij("5 sterren", verdeling[5]),
          ]),
          inline: true,
        },
        { name: "Verdeling van beoordelingen", value: blok(verdelingRegels) },
        { name: "Voltooide bestellingen, laatste 7 dagen", value: blok(sparkRegels) },
        { name: "Populairste diensten", value: blok(dienstRegels) },
        {
          name: "Server",
          value: blok([
            rij("Leden", guild.memberCount),
            rij("Kanalen", guild.channels.cache.size),
            rij("Rollen", guild.roles.cache.size),
            rij("Boost", boost, 7),
          ]),
          inline: true,
        },
        {
          name: "Systeem",
          value: blok([rij("Status", "Online"), rij("Ping", ping)]) + `Online sinds <t:${opSinds}:R>`,
          inline: true,
        }
      )
      .setFooter({ text: "TS SERVICES  ·  Laatst bijgewerkt" })
      .setTimestamp();

    if (guild.iconURL()) embed.setThumbnail(guild.iconURL());
    return embed;
  }

  async function update() {
    try {
      const kanaal = await client.channels.fetch(STATS_CHANNEL);
      const embed = await bouwEmbed(kanaal.guild);

      // bestaand statistiekenbericht zoeken (ook de oude titel), anders een nieuw plaatsen
      const recent = await kanaal.messages.fetch({ limit: 50 });
      const bestaand = recent.find(
        (m) =>
          m.author.id === client.user.id &&
          ["Statistieken", "Statistieken & prestaties"].includes(m.embeds[0]?.title)
      );
      if (bestaand) await bestaand.edit({ embeds: [embed] });
      else await kanaal.send({ embeds: [embed] });
    } catch (err) {
      console.error("[stats] Bijwerken mislukt:", err);
    }
  }

  client.once("clientReady", () => {
    if (!STATS_CHANNEL) {
      console.log("[stats] Geen STATS_CHANNEL ingevuld, statistieken staan uit.");
      return;
    }
    update();
    setInterval(update, UPDATE_MINUTEN * 60_000);
    console.log("[stats] Live statistieken actief");
  });
}
