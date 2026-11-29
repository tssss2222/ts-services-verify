import { EmbedBuilder } from "discord.js";

// ====== INSTELLEN ======
const STATS_CHANNEL = "1576735081026949391";   // kanaal waar de statistieken in komen
const LOG_CHANNEL = "1574186411270082680";      // logs van gesloten tickets
const REVIEWS_CHANNEL = "1574521795367665664";  // reviews
const TICKET_CATEGORY = "1574183173259005952";  // categorie met de tickets
const UPDATE_MINUTEN = 10;                      // hoe vaak de cijfers worden bijgewerkt
// =======================

const MAX_BERICHTEN = 5000; // maximaal aantal berichten dat per kanaal wordt doorlopen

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
  async function bouwEmbed(guild) {
    // voltooide bestellingen = aantal "Ticket gesloten"-logs van de bot
    const logKanaal = await client.channels.fetch(LOG_CHANNEL);
    const logs = await alleBerichten(logKanaal);
    const voltooid = logs.filter(
      (m) => m.author.id === client.user.id && m.embeds[0]?.title === "Ticket gesloten"
    ).length;

    // gemiddelde beoordeling = gemiddelde van alle "Nieuwe review"-embeds
    const reviewKanaal = await client.channels.fetch(REVIEWS_CHANNEL);
    const reviews = await alleBerichten(reviewKanaal);
    const scores = reviews
      .filter((m) => m.author.id === client.user.id && m.embeds[0]?.title === "Nieuwe review")
      .map((m) => parseInt(m.embeds[0].description?.match(/(\d)\/5/)?.[1], 10))
      .filter((n) => n >= 1 && n <= 5);
    const gemiddeld = scores.length
      ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1).replace(".", ",")
      : null;

    // open tickets = tickets in de categorie
    await guild.channels.fetch();
    const open = guild.channels.cache.filter(
      (c) => c.parentId === TICKET_CATEGORY && c.topic?.startsWith("ticket:")
    ).size;

    return new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("Statistieken")
      .setDescription(
        `**TS SERVICES in cijfers**\n` +
          `> Deze cijfers worden automatisch bijgewerkt.\n\n` +
          `*Tevreden klanten zijn ons belangrijkste doel.*`
      )
      .addFields(
        { name: "Voltooide bestellingen", value: `**${voltooid}**`, inline: true },
        {
          name: "Gemiddelde beoordeling",
          value: gemiddeld ? `**${gemiddeld}** / 5\n*${scores.length} reviews*` : "*Nog geen reviews*",
          inline: true,
        },
        { name: "Open tickets", value: `**${open}**`, inline: true }
      )
      .setFooter({ text: "Laatst bijgewerkt" })
      .setTimestamp();
  }

  async function update() {
    try {
      const kanaal = await client.channels.fetch(STATS_CHANNEL);
      const embed = await bouwEmbed(kanaal.guild);

      // bestaand statistiekenbericht zoeken, anders een nieuw plaatsen
      const recent = await kanaal.messages.fetch({ limit: 50 });
      const bestaand = recent.find(
        (m) => m.author.id === client.user.id && m.embeds[0]?.title === "Statistieken"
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
