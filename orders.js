import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  ChannelType,
  AttachmentBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";

// ====== INSTELLEN ======
const ORDERS_CHANNEL = "1576724799495868536";   // hier komen nieuwe bestellingen (staff)
const LOG_CHANNEL = "1574186411270082680";      // logs + transcripts van gesloten tickets
const REVIEWS_CHANNEL = "1574521795367665664";  // hier komen de reviews
const TICKET_CATEGORY = "";                     // ID van de categorie waar tickets in komen (leeg = zelfde als #bestellingen)
const STAFF_ROLE_ID = "1574053745938014310";                       // optioneel: staff-rol ID, die ziet altijd alle tickets

const SERVICES = [
  "Small Custom Bot",
  "Large Custom Bot",
  "Starter Server",
  "Advanced Server",
  "Premium Server",
  "Ultimate Server",
  "AI-systeem",
  "Eigen script of systeem",
  "Overig",
];
// =======================

const P = PermissionFlagsBits;
const geenPings = { parse: [] };

const isStaff = (i) => Boolean(i.memberPermissions?.has(P.ManageMessages));
const veld = (embed, naam) => embed?.fields?.find((f) => f.name === naam)?.value;
const tijd = (d) =>
  d.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "short", timeStyle: "medium" });

function ticketKnoppen(behandeld) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("t_claim")
      .setLabel("Behandelen")
      .setEmoji("🙋")
      .setStyle(ButtonStyle.Success)
      .setDisabled(behandeld),
    new ButtonBuilder().setCustomId("t_close").setLabel("Sluiten").setEmoji("🔒").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("t_transcript").setLabel("Transcript").setEmoji("📄").setStyle(ButtonStyle.Secondary)
  );
}

async function maakTranscript(channel) {
  const alle = [];
  let before;
  while (true) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (!batch.size) break;
    alle.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  alle.reverse();

  const regels = [`Transcript van #${channel.name}`, `Gemaakt op ${tijd(new Date())}`, "=".repeat(40), ""];
  for (const m of alle) {
    let tekst = m.content || "";
    for (const e of m.embeds) {
      const delen = [e.title, e.description, ...(e.fields || []).map((f) => `${f.name}: ${f.value}`)].filter(Boolean);
      if (delen.length) tekst += `${tekst ? "\n" : ""}[embed] ${delen.join(" | ")}`;
    }
    for (const a of m.attachments.values()) tekst += `${tekst ? "\n" : ""}[bijlage] ${a.url}`;
    if (!tekst) continue;
    regels.push(`[${tijd(m.createdAt)}] ${m.author.username}: ${tekst}`);
  }
  return new AttachmentBuilder(Buffer.from(regels.join("\n"), "utf8"), { name: `transcript-${channel.name}.txt` });
}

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
  ].map((c) => c.toJSON());

  client.once("clientReady", async () => {
    try {
      for (const c of commands) await client.application.commands.create(c);
      // oude /review (uit de vorige versie) opruimen, reviews gaan nu via DM
      const bestaand = await client.application.commands.fetch();
      const oud = bestaand.find((c) => c.name === "review" && c.description === "Laat een review achter");
      if (oud) await oud.delete();
      console.log("[orders] /bestel geregistreerd");
    } catch (err) {
      console.error("[orders] Registreren mislukt:", err);
    }
  });

  // ===== Bestelling accepteren: ticket aanmaken =====
  async function accepteer(i, userId) {
    await i.update({ components: [] }); // meteen knoppen weg, voorkomt dubbel klikken
    const order = i.message.embeds[0];
    try {
      const user = await client.users.fetch(userId).catch(() => null);
      const member = await i.guild.members.fetch(userId).catch(() => null);
      if (!user || !member) {
        const e = EmbedBuilder.from(order).setColor(0xed4245).addFields({
          name: "Status",
          value: "❌ Klant niet gevonden (heeft de server verlaten?)",
        });
        return i.editReply({ embeds: [e], components: [] });
      }

      // zelfde staff-rechten als #bestellingen, plus de klant en de bot
      const rechten = i.channel.permissionOverwrites.cache
        .filter((o) => ![i.guild.id, userId, client.user.id].includes(o.id))
        .map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }));
      rechten.push(
        { id: i.guild.id, deny: [P.ViewChannel] },
        { id: userId, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks] },
        {
          id: client.user.id,
          allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks, P.ManageChannels],
        }
      );
      if (STAFF_ROLE_ID) {
        rechten.push({ id: STAFF_ROLE_ID, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] });
      }

      const channel = await i.guild.channels.create({
        name: `ticket-${user.username}`.slice(0, 90),
        type: ChannelType.GuildText,
        parent: TICKET_CATEGORY || i.channel.parentId || undefined,
        topic: `ticket:${userId}`,
        permissionOverwrites: rechten,
      });

      const dienst = veld(order, "Dienst") || "-";
      const embed = new EmbedBuilder()
        .setTitle(`🎫 Ticket · ${dienst}`)
        .setColor(0x5865f2)
        .addFields(
          { name: "Klant", value: `<@${userId}>` },
          { name: "Dienst", value: dienst },
          { name: "Details", value: veld(order, "Details") || "-" },
          { name: "Behandeld door", value: "⏳ Nog niemand" }
        )
        .setTimestamp();
      await channel.send({
        content: `<@${userId}> welkom! Een teamlid helpt je zo.`,
        embeds: [embed],
        components: [ticketKnoppen(false)],
      });

      const bijgewerkt = EmbedBuilder.from(order)
        .setColor(0x57f287)
        .addFields({ name: "Status", value: `✅ Geaccepteerd door <@${i.user.id}> → ${channel}` });
      await i.editReply({ embeds: [bijgewerkt], components: [] });

      await user
        .send(`✅ Je bestelling bij **TS SERVICES** is **geaccepteerd**! Ga naar je ticket: ${channel}`)
        .catch(() => {}); // DM's staan soms uit
    } catch (err) {
      console.error("[orders] Ticket maken mislukt:", err);
      const e = EmbedBuilder.from(order).setColor(0xed4245).addFields({
        name: "Status",
        value: "❌ Ticket maken mislukt. Check de rechten van de bot (kanalen beheren).",
      });
      await i.editReply({ embeds: [e], components: [] }).catch(() => {});
    }
  }

  // ===== Ticket sluiten: log + transcript + DM =====
  async function sluit(i) {
    const channel = i.channel;
    const oud = i.message.embeds[0];
    await i.update({ components: [] });
    await channel.send("🔒 Ticket wordt gesloten, een momentje...");

    const eigenaarId = channel.topic?.match(/^ticket:(\d+)/)?.[1];

    let transcript = null;
    try {
      transcript = await maakTranscript(channel);
    } catch (err) {
      console.error("[orders] Transcript mislukt:", err);
    }

    const logEmbed = new EmbedBuilder()
      .setTitle("🔒 Ticket gesloten")
      .setColor(0xed4245)
      .addFields(
        { name: "Ticket", value: `#${channel.name}`, inline: true },
        { name: "Klant", value: eigenaarId ? `<@${eigenaarId}>` : "onbekend", inline: true },
        { name: "Dienst", value: veld(oud, "Dienst") || "-", inline: true },
        { name: "Behandeld door", value: veld(oud, "Behandeld door") || "-", inline: true },
        { name: "Gesloten door", value: `<@${i.user.id}>`, inline: true }
      )
      .setTimestamp();

    let logBericht = null;
    try {
      const logKanaal = await client.channels.fetch(LOG_CHANNEL);
      logBericht = await logKanaal.send({
        embeds: [logEmbed],
        files: transcript ? [transcript] : [],
        allowedMentions: geenPings,
      });
    } catch (err) {
      console.error("[orders] Log versturen mislukt:", err);
    }

    if (eigenaarId) {
      const user = await client.users.fetch(eigenaarId).catch(() => null);
      if (user) {
        const dm = new EmbedBuilder()
          .setTitle("Bedankt voor je bestelling! 💙")
          .setDescription("Je ticket bij **TS SERVICES** is gesloten.\nWat vond je van onze service? Laat een review achter!")
          .setColor(0x5865f2);
        const knoppen = [
          new ButtonBuilder().setCustomId("r_review").setLabel("Review achterlaten").setEmoji("⭐").setStyle(ButtonStyle.Primary),
        ];
        if (logBericht?.attachments.size) {
          knoppen.push(
            new ButtonBuilder()
              .setCustomId(`r_transcript_${logBericht.id}`)
              .setLabel("Transcript")
              .setEmoji("📄")
              .setStyle(ButtonStyle.Secondary)
          );
        }
        await user
          .send({ embeds: [dm], components: [new ActionRowBuilder().addComponents(knoppen)] })
          .catch(() => {});
      }
    }

    setTimeout(() => channel.delete().catch(() => {}), 5000);
  }

  client.on("interactionCreate", async (i) => {
    try {
      // ===== /bestel =====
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
        const rij = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`o_accept_${i.user.id}`).setLabel("Accepteren").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`o_decline_${i.user.id}`).setLabel("Afwijzen").setStyle(ButtonStyle.Danger)
        );
        const ch = await client.channels.fetch(ORDERS_CHANNEL);
        await ch.send({ embeds: [embed], components: [rij] });
        return i.reply({
          content: "✅ Je bestelling is doorgegeven! Zodra we hem accepteren krijg je een ticket.",
          ephemeral: true,
        });
      }

      // ===== Knoppen =====
      if (i.isButton()) {
        const id = i.customId;

        // bestelling accepteren / afwijzen (staff)
        if (id.startsWith("o_accept_") || id.startsWith("o_decline_")) {
          if (!isStaff(i)) return i.reply({ content: "⛔ Alleen staff kan dit doen.", ephemeral: true });
          const [, actie, userId] = id.split("_");
          if (actie === "accept") return accepteer(i, userId);

          const embed = EmbedBuilder.from(i.message.embeds[0])
            .setColor(0xed4245)
            .addFields({ name: "Status", value: `❌ Afgewezen door <@${i.user.id}>` });
          await i.update({ embeds: [embed], components: [] });
          const user = await client.users.fetch(userId).catch(() => null);
          await user
            ?.send("❌ Je bestelling bij **TS SERVICES** is helaas **afgewezen**. Neem contact op voor meer info.")
            .catch(() => {});
          return;
        }

        // ticketknoppen (staff)
        if (id.startsWith("t_")) {
          if (!isStaff(i)) return i.reply({ content: "⛔ Alleen staff kan dit doen.", ephemeral: true });

          if (id === "t_claim") {
            const oud = i.message.embeds[0];
            const velden = oud.fields.map((f) => ({
              name: f.name,
              value: f.name === "Behandeld door" ? `<@${i.user.id}>` : f.value,
            }));
            const embed = EmbedBuilder.from(oud).setFields(velden);
            await i.update({ embeds: [embed], components: [ticketKnoppen(true)] });
            return i.channel.send({ content: `🙋 <@${i.user.id}> behandelt dit ticket.`, allowedMentions: geenPings });
          }

          if (id === "t_transcript") {
            await i.deferReply({ ephemeral: true });
            const bestand = await maakTranscript(i.channel);
            return i.editReply({ content: "📄 Hier is het transcript tot nu toe:", files: [bestand] });
          }

          if (id === "t_close") return sluit(i);
        }

        // review-knop in de DM
        if (id === "r_review") {
          const modal = new ModalBuilder().setCustomId("r_modal").setTitle("Review achterlaten");
          modal.addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId("sterren")
                .setLabel("Aantal sterren (1 t/m 5)")
                .setStyle(TextInputStyle.Short)
                .setMinLength(1)
                .setMaxLength(1)
                .setRequired(true)
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId("tekst")
                .setLabel("Wat vond je van onze service?")
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(800)
                .setRequired(true)
            )
          );
          return i.showModal(modal);
        }

        // transcript-knop in de DM
        if (id.startsWith("r_transcript_")) {
          await i.deferReply();
          const logId = id.split("_")[2];
          const logKanaal = await client.channels.fetch(LOG_CHANNEL);
          const bericht = await logKanaal.messages.fetch(logId).catch(() => null);
          const bijlage = bericht?.attachments.first();
          if (!bijlage) return i.editReply("Het transcript is niet meer beschikbaar.");
          return i.editReply({
            content: "📄 Hier is je transcript:",
            files: [new AttachmentBuilder(bijlage.url, { name: bijlage.name })],
          });
        }
      }

      // ===== Review versturen =====
      if (i.isModalSubmit() && i.customId === "r_modal") {
        const sterren = parseInt(i.fields.getTextInputValue("sterren"), 10);
        const tekst = i.fields.getTextInputValue("tekst");
        if (!(sterren >= 1 && sterren <= 5)) {
          return i.reply({ content: "Vul bij sterren een getal van 1 t/m 5 in.", ephemeral: true });
        }
        const embed = new EmbedBuilder()
          .setTitle("⭐ Nieuwe review")
          .setDescription(`${"⭐".repeat(sterren)}${"☆".repeat(5 - sterren)}\n\n${tekst}`)
          .setColor(0xffd700)
          .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
          .setFooter({ text: "TS SERVICES" })
          .setTimestamp();
        const ch = await client.channels.fetch(REVIEWS_CHANNEL);
        await ch.send({ embeds: [embed], allowedMentions: geenPings });

        // review-knop weghalen zodat je maar één keer kunt reviewen
        if (i.isFromMessage()) {
          const rest = i.message.components[0].components
            .filter((c) => c.customId !== "r_review")
            .map((c) => ButtonBuilder.from(c));
          await i.update({ components: rest.length ? [new ActionRowBuilder().addComponents(rest)] : [] });
          return i.followUp("⭐ Bedankt voor je review!");
        }
        return i.reply("⭐ Bedankt voor je review!");
      }
    } catch (err) {
      console.error("[orders] fout:", err);
      const melding = { content: "Er ging iets mis.", ephemeral: true };
      if (i.replied || i.deferred) i.followUp(melding).catch(() => {});
      else if (i.reply) i.reply(melding).catch(() => {});
    }
  });
}
