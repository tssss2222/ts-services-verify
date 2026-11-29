import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
} from "discord.js";

// ====== INSTELLEN ======
const ORDERS_CHANNEL = "1576724799495868536";
const REVIEWS_CHANNEL = "1576724903015620608";
const SERVICES = ["Discord bot", "Server setup", "Logo"]; // jouw diensten
// =======================

export default function setupOrders(client) {
  const commands = [
    new SlashCommandBuilder()
      .setName("bestel")
      .setDescription("Plaats een bestelling bij TS SERVICES")
      .addStringOption((o) =>
        o
          .setName("dienst")
          .setDescription("Welke dienst?")
          .setRequired(true)
          .addChoices(...SERVICES.map((s) => ({ name: s, value: s })))
      )
      .addStringOption((o) =>
        o.setName("details").setDescription("Wat wil je precies?").setRequired(true).setMaxLength(1000)
      ),
    new SlashCommandBuilder()
      .setName("review")
      .setDescription("Laat een review achter")
      .addIntegerOption((o) =>
        o.setName("sterren").setDescription("1 t/m 5").setRequired(true).setMinValue(1).setMaxValue(5)
      )
      .addStringOption((o) =>
        o.setName("tekst").setDescription("Je review").setRequired(true).setMaxLength(800)
      ),
  ].map((c) => c.toJSON());

  // create (geen set), zodat bestaande commando's niet worden overschreven
  client.once("clientReady", async () => {
    try {
      for (const c of commands) await client.application.commands.create(c);
      console.log("[orders] /bestel en /review geregistreerd");
    } catch (err) {
      console.error("[orders] Registreren mislukt:", err);
    }
  });

  client.on("interactionCreate", async (i) => {
    try {
      // /bestel
      if (i.isChatInputCommand() && i.commandName === "bestel") {
        const embed = new EmbedBuilder()
          .setTitle("🛒 Nieuwe bestelling")
          .setColor(0x5865f2)
          .addFields(
            { name: "Klant", value: `<@${i.user.id}>` },
            { name: "Dienst", value: i.options.getString("dienst") },
            { name: "Details", value: i.options.getString("details") }
          )
          .setFooter({ text: `Bestelling van ${i.user.username}` })
          .setTimestamp();
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`order_accept_${i.user.id}`)
            .setLabel("Accepteren")
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`order_decline_${i.user.id}`)
            .setLabel("Afwijzen")
            .setStyle(ButtonStyle.Danger)
        );
        const ch = await client.channels.fetch(ORDERS_CHANNEL);
        await ch.send({ embeds: [embed], components: [row] });
        return i.reply({
          content: "✅ Je bestelling is doorgegeven! We nemen snel contact met je op.",
          ephemeral: true,
        });
      }

      // knoppen
      if (i.isButton() && i.customId.startsWith("order_")) {
        if (!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
          return i.reply({ content: "⛔ Alleen staff kan dit doen.", ephemeral: true });
        }
        const [, action, userId] = i.customId.split("_");
        const accepted = action === "accept";
        const embed = EmbedBuilder.from(i.message.embeds[0])
          .setColor(accepted ? 0x57f287 : 0xed4245)
          .addFields({
            name: "Status",
            value: `${accepted ? "✅ Geaccepteerd" : "❌ Afgewezen"} door <@${i.user.id}>`,
          });
        await i.update({ embeds: [embed], components: [] });
        const user = await client.users.fetch(userId).catch(() => null);
        if (user) {
          await user
            .send(
              accepted
                ? "✅ Je bestelling bij TS SERVICES is **geaccepteerd**! We gaan ermee aan de slag."
                : "❌ Je bestelling bij TS SERVICES is helaas **afgewezen**. Neem contact op voor meer info."
            )
            .catch(() => {}); // DM's staan soms uit
        }
        return;
      }

      // /review
      if (i.isChatInputCommand() && i.commandName === "review") {
        const stars = i.options.getInteger("sterren");
        const embed = new EmbedBuilder()
          .setTitle("Nieuwe review")
          .setDescription(`${"⭐".repeat(stars)}\n\n**"${i.options.getString("tekst")}"**`)
          .setColor(0xffd700)
          .setFooter({ text: `Review van ${i.user.username}` })
          .setTimestamp();
        const ch = await client.channels.fetch(REVIEWS_CHANNEL);
        await ch.send({ embeds: [embed] });
        return i.reply({ content: "⭐ Bedankt voor je review!", ephemeral: true });
      }
    } catch (err) {
      console.error("[orders] fout:", err);
      if (!i.replied && !i.deferred) {
        i.reply({ content: "Er ging iets mis.", ephemeral: true }).catch(() => {});
      }
    }
  });
}
