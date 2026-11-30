import {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
  ChannelType,
  AttachmentBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";

// ====== INSTELLEN ======
const ORDERS_CHANNEL = "1576724799495868536";   // nieuwe bestellingen (staff)
const LOG_CHANNEL = "1574186411270082680";      // logs + transcripts van gesloten tickets
const REVIEWS_CHANNEL = "1574521795367665664";  // reviews
const STAFF_ROLE_ID = "1574053745938014310";    // staff-rol: wordt getagd bij bestellingen en tickets
const TICKET_CATEGORY = "1574183173259005952";  // categorie waar de tickets in komen
const BESTEL_COOLDOWN_MS = 2 * 60_000;          // wachttijd tussen twee bestellingen van dezelfde klant

// De kleur van ALLE embeds. Zet hier de hexcode van jouw kleur uit de foto (0x + 6 tekens).
const KLEUR = 0x00bfff;
const GEEL = 0xfee75c;  // reviews
const GROEN = 0x57f287; // geaccepteerd
const ROOD = 0xed4245;  // afgewezen

// Diensten in het keuzemenu van /bestel
const SERVICES = [
  { naam: "Small Custom Bot", prijs: "vanaf €5", kort: "Eigen bot met eigen naam en profielfoto", emoji: "🤖" },
  { naam: "Large Custom Bot", prijs: "vanaf €15", kort: "Uitgebreid, meerdere systemen en automatiseringen", emoji: "🤖" },
  { naam: "Starter Server", prijs: "vanaf €4", kort: "10-15 rollen en kanalen, basis machtigingen", emoji: "🏗️" },
  { naam: "Advanced Server", prijs: "vanaf €8,50", kort: "Welkomstbot, moderatiebot en automatisering", emoji: "🏗️" },
  { naam: "Premium Server", prijs: "vanaf €11,50", kort: "Ticketbot, verificatie en automod", emoji: "🏗️" },
  { naam: "Ultimate Server", prijs: "vanaf €15", kort: "Alles erop en eraan, inclusief beveiliging", emoji: "🏗️" },
  { naam: "AI-systeem", prijs: "vanaf €5", kort: "AI in een eigen kanaal van jouw server", emoji: "🧠" },
  { naam: "Eigen script of systeem", prijs: "op basis van grootte", kort: "Script of systeem op maat voor je bot", emoji: "📜" },
  { naam: "Overig", prijs: "in overleg", kort: "Iets anders? Vertel ons wat je nodig hebt", emoji: "💬" },
];

// Betaalmethodes (eigen server-emoji's)
const PAYMENTS = [
  { key: "paypal", naam: "PayPal", emoji: { name: "emoji_7", id: "1574050707835981936" }, tekst: "<:emoji_7:1574050707835981936>" },
  { key: "tikkie", naam: "Tikkie", emoji: { name: "emoji_5", id: "1574020607492882544" }, tekst: "<:emoji_5:1574020607492882544>" },
  { key: "gift", naam: "Discord Gift", emoji: { name: "emoji_5", id: "1574020558671183963" }, tekst: "<:emoji_5:1574020558671183963>" },
  { key: "giftcard", naam: "Giftcard", emoji: { name: "emoji_4", id: "1574020327913295902" }, tekst: "<:emoji_4:1574020327913295902>" },
];
// =======================

const P = PermissionFlagsBits;
const geenPings = { parse: [] };

// veldnamen (worden ook door stats.js en deze file teruggelezen, dus niet aanpassen)
const F_KLANT = "Klant";
const F_DIENST = "Dienst";
const F_PRIJS = "Indicatie";
const F_BETAALD = "Betaalmethode";
const F_REF = "Bestelnummer";
const F_DETAILS = "Details";
const F_EXTRA = "Extra";
const F_BEHANDELD = "Behandeld door";

const cooldowns = new Map(); // userId -> tijdstip laatste bestelling

const isStaff = (i) => Boolean(i.memberPermissions?.has(P.ManageMessages));
const veld = (embed, naam) => embed?.fields?.find((f) => f.name === naam)?.value;
const quote = (tekst) => `> ${tekst.replace(/\n/g, "\n> ")}`.slice(0, 1000);
const tijd = (d) =>
  d.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "short", timeStyle: "medium" });
const maakRef = () => Date.now().toString(36).slice(-5).toUpperCase();
const refUit = (embed) => veld(embed, F_REF)?.replace("#", "");
const betaalTekst = (p) => `${p.tekst} ${p.naam}`;

// geen thumbnail meer: op telefoon neemt die ruimte in en wordt de tekst smal gedrukt
const metLogo = (embed) => embed;

const ticketKnoppen = (behandeld) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("t_claim").setLabel("Behandelen").setStyle(ButtonStyle.Success).setDisabled(behandeld),
    new ButtonBuilder().setCustomId("t_close").setLabel("Sluiten").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("t_transcript").setLabel("Transcript").setStyle(ButtonStyle.Secondary)
  );

const bestelMenu = () =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("b_select")
      .setPlaceholder("Kies de dienst die je wilt bestellen")
      .addOptions(
        SERVICES.map((s, idx) => ({
          label: s.naam,
          value: String(idx),
          description: `${s.prijs} · ${s.kort}`.slice(0, 55),
          emoji: s.emoji,
        }))
      )
  );

const betaalMenu = (dienstIdx) =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`b_pay_${dienstIdx}`)
      .setPlaceholder("Kies je betaalmethode")
      .addOptions(
        PAYMENTS.map((p) => ({
          label: p.naam,
          value: p.key,
          emoji: p.emoji,
        }))
      )
  );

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
      .setDMPermission(false),
  ].map((c) => c.toJSON());

  client.once("clientReady", async () => {
    try {
      // create overschrijft de oude /bestel (met opties) door deze nieuwe versie met keuzemenu
      for (const c of commands) await client.application.commands.create(c);
      // oude /review (uit een eerdere versie) opruimen, reviews gaan via DM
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
    await i.update({ components: [] }); // knoppen meteen weg, voorkomt dubbel klikken
    const order = i.message.embeds[0];
    try {
      const user = await client.users.fetch(userId).catch(() => null);
      const member = await i.guild.members.fetch(userId).catch(() => null);
      if (!user || !member) {
        const e = EmbedBuilder.from(order)
          .setColor(KLEUR)
          .addFields({ name: "Mislukt", value: "Klant niet gevonden, mogelijk heeft hij de server verlaten." });
        return i.editReply({ embeds: [e], components: [] });
      }

      // zelfde staff-rechten als #bestellingen, plus staff-rol, klant en bot
      const rechten = i.channel.permissionOverwrites.cache
        .filter((o) => ![i.guild.id, userId, client.user.id, STAFF_ROLE_ID].includes(o.id))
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

      const dienst = veld(order, F_DIENST) || "-";
      const betaald = veld(order, F_BETAALD);
      const ref = refUit(order);
      const extra = veld(order, F_EXTRA);
      const ticketEmbed = metLogo(
        new EmbedBuilder()
          .setColor(KLEUR)
          .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
          .setTitle(`🎫 Ticket · ${dienst}`)
          .setDescription(
            `Welkom in je ticket, <@${userId}>.\n\n` +
              `**Hoe gaat het nu verder?**\n` +
              `> Een teamlid pakt je bestelling zo snel mogelijk op.\n` +
              `> Daarna bespreken we samen je wensen en sturen we je een prijsopgave.\n\n` +
              `*Heb je nog extra informatie, voorbeelden of afbeeldingen? Stuur die gerust hier in het ticket.*`
          )
          .addFields(
            { name: F_KLANT, value: `<@${userId}>`, inline: true },
            { name: F_DIENST, value: dienst, inline: true },
            { name: F_BEHANDELD, value: "*Nog niemand*", inline: true },
            ...(betaald ? [{ name: F_BETAALD, value: betaald, inline: true }] : []),
            ...(ref ? [{ name: F_REF, value: `#${ref}`, inline: true }] : []),
            { name: F_DETAILS, value: veld(order, F_DETAILS) || "-" },
            ...(extra ? [{ name: F_EXTRA, value: extra }] : [])
          )
          .setTimestamp(),
        i.guild
      );
      await channel.send({
        content: STAFF_ROLE_ID
          ? `<@&${STAFF_ROLE_ID}> er staat een nieuw ticket klaar om te behandelen.\n<@${userId}>`
          : `<@${userId}>`,
        embeds: [ticketEmbed],
        components: [ticketKnoppen(false)],
        allowedMentions: { users: [userId], roles: STAFF_ROLE_ID ? [STAFF_ROLE_ID] : [] },
      });

      const bijgewerkt = EmbedBuilder.from(order)
        .setColor(GROEN)
        .addFields({ name: "Geaccepteerd", value: `Door <@${i.user.id}>\nTicket: ${channel}` });
      await i.editReply({ embeds: [bijgewerkt], components: [] });

      const dm = metLogo(
        new EmbedBuilder()
          .setColor(GROEN)
          .setTitle("Bestelling geaccepteerd")
          .setDescription(
            `Goed nieuws, je bestelling voor **${dienst}** is geaccepteerd.\n\n` +
              `> Er is een ticket voor je aangemaakt: ${channel}\n` +
              `> Een teamlid neemt daar zo contact met je op.\n` +
              (ref ? `> **Bestelnummer:** #${ref}\n` : "") +
              `\n*Heb je alvast aanvullende wensen? Zet die gerust in je ticket.*`
          ),
        i.guild
      );
      await user.send({ embeds: [dm] }).catch(() => {}); // DM's staan soms uit
    } catch (err) {
      console.error("[orders] Ticket maken mislukt:", err);
      const e = EmbedBuilder.from(order)
        .setColor(KLEUR)
        .addFields({ name: "Mislukt", value: "Ticket maken mislukt. Controleer of de bot kanalen mag beheren." });
      await i.editReply({ embeds: [e], components: [] }).catch(() => {});
    }
  }

  // ===== Ticket sluiten: log + transcript + DM =====
  async function sluit(i) {
    const channel = i.channel;
    const oud = i.message.embeds[0];
    await i.update({ components: [] });
    await channel.send("Dit ticket wordt over enkele seconden gesloten.");

    const eigenaarId = channel.topic?.match(/^ticket:(\d+)/)?.[1];

    let transcript = null;
    try {
      transcript = await maakTranscript(channel);
    } catch (err) {
      console.error("[orders] Transcript mislukt:", err);
    }

    // let op: titel "Ticket gesloten" en veldnamen worden door stats.js gelezen
    const logEmbed = metLogo(
      new EmbedBuilder()
        .setColor(KLEUR)
        .setTitle("Ticket gesloten")
        .setDescription(`Het ticket **#${channel.name}** is gesloten.\n*Het volledige transcript staat als bijlage bij dit bericht.*`)
        .addFields(
          { name: F_KLANT, value: eigenaarId ? `<@${eigenaarId}>` : "onbekend", inline: true },
          { name: F_DIENST, value: veld(oud, F_DIENST) || "-", inline: true },
          { name: F_BEHANDELD, value: veld(oud, F_BEHANDELD) || "-", inline: true },
          { name: "Gesloten door", value: `<@${i.user.id}>`, inline: true }
        )
        .setTimestamp(),
      channel.guild
    );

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
        const dm = metLogo(
          new EmbedBuilder()
            .setColor(KLEUR)
            .setTitle("Bedankt voor je bestelling")
            .setDescription(
              `Je ticket bij **TS SERVICES** is gesloten.\n\n` +
                `> Wat vond je van onze service?\n` +
                `> Met een korte review help je ons en andere klanten enorm.\n\n` +
                `*Klik hieronder op de knop om een review achter te laten. Je kunt hier ook een transcript van je ticket opvragen.*`
            ),
          channel.guild
        );
        const knoppen = [
          new ButtonBuilder().setCustomId("r_review").setLabel("Review achterlaten").setEmoji("⭐").setStyle(ButtonStyle.Primary),
        ];
        if (logBericht?.attachments.size) {
          knoppen.push(
            new ButtonBuilder().setCustomId(`r_transcript_${logBericht.id}`).setLabel("Transcript").setStyle(ButtonStyle.Secondary)
          );
        }
        await user.send({ embeds: [dm], components: [new ActionRowBuilder().addComponents(knoppen)] }).catch(() => {});
      }
    }

    setTimeout(() => channel.delete().catch(() => {}), 5000);
  }

  client.on("interactionCreate", async (i) => {
    try {
      // ===== /bestel: toon keuzemenu =====
      if (i.isChatInputCommand() && i.commandName === "bestel") {
        if (!i.guild) return i.reply({ content: "Je kunt alleen bestellen in de server.", ephemeral: true });

        // maar één open ticket tegelijk
        const open = i.guild.channels.cache.find(
          (c) => c.parentId === TICKET_CATEGORY && c.topic?.split(":")[1] === i.user.id
        );
        if (open) {
          return i.reply({
            content: `**Je hebt al een open ticket.**\n> Ga naar ${open} om verder te gaan. Pas als dat ticket gesloten is kun je opnieuw bestellen.`,
            ephemeral: true,
          });
        }

        const embed = metLogo(
          new EmbedBuilder()
            .setColor(KLEUR)
            .setAuthor({ name: "TS SERVICES", iconURL: i.guild.iconURL() ?? undefined })
            .setTitle("Bestelling plaatsen")
            .setDescription(
              `**Kies hieronder de dienst die je wilt bestellen.**\n\n` +
                `> Na je keuze kies je je betaalmethode en vul je kort in wat je precies wilt.\n` +
                `> Een teamlid beoordeelt je bestelling, daarna maken we een privéticket voor je aan.\n\n` +
                `*Alle prijzen zijn "vanaf". Je krijgt vooraf een prijsopgave op basis van je wensen. Je hebt 15 minuten om je keuze te maken.*`
            ),
          i.guild
        );
        return i.reply({ embeds: [embed], components: [bestelMenu()], ephemeral: true });
      }

      // ===== Dienst gekozen: betaalmethode kiezen =====
      if (i.isStringSelectMenu() && i.customId === "b_select") {
        const s = SERVICES[parseInt(i.values[0], 10)];
        if (!s) return i.reply({ content: "Deze dienst bestaat niet meer, gebruik /bestel opnieuw.", ephemeral: true });

        const embed = metLogo(
          new EmbedBuilder()
            .setColor(KLEUR)
            .setAuthor({ name: "TS SERVICES", iconURL: i.guild?.iconURL() ?? undefined })
            .setTitle("Kies je betaalmethode")
            .setDescription(
              `Je hebt gekozen voor **${s.naam}** (${s.prijs}).\n\n` +
                `**Hoe wil je betalen?**\n` +
                PAYMENTS.map((p) => `> ${betaalTekst(p)}`).join("\n") +
                `\n\n*Na je keuze vul je kort in wat je precies wilt.*`
            ),
          i.guild
        );
        return i.update({ embeds: [embed], components: [betaalMenu(i.values[0])] });
      }

      // ===== Betaalmethode gekozen: formulier openen =====
      if (i.isStringSelectMenu() && i.customId.startsWith("b_pay_")) {
        const idx = i.customId.split("_")[2];
        const s = SERVICES[parseInt(idx, 10)];
        const p = PAYMENTS.find((x) => x.key === i.values[0]);
        if (!s || !p) return i.reply({ content: "Er ging iets mis, gebruik /bestel opnieuw.", ephemeral: true });

        const modal = new ModalBuilder().setCustomId(`b_modal_${idx}_${p.key}`).setTitle("Bestelling plaatsen");
        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("details")
              .setLabel(`Wat wil je precies? (${s.naam})`.slice(0, 45))
              .setPlaceholder("Beschrijf je wensen, gewenste functies, stijl of voorbeelden")
              .setStyle(TextInputStyle.Paragraph)
              .setMinLength(10)
              .setMaxLength(1000)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("extra")
              .setLabel("Beheer, budget of deadline (optioneel)")
              .setPlaceholder("Bijvoorbeeld: hosting via jullie, budget €10, klaar voor vrijdag")
              .setStyle(TextInputStyle.Short)
              .setMaxLength(200)
              .setRequired(false)
          )
        );
        return i.showModal(modal);
      }

      // ===== Formulier ingediend: bestelling plaatsen =====
      if (i.isModalSubmit() && i.customId.startsWith("b_modal_")) {
        const delen = i.customId.split("_");
        const s = SERVICES[parseInt(delen[2], 10)];
        const p = PAYMENTS.find((x) => x.key === delen[3]);
        if (!s || !p) return i.reply({ content: "Deze dienst bestaat niet meer, gebruik /bestel opnieuw.", ephemeral: true });

        const wacht = BESTEL_COOLDOWN_MS - (Date.now() - (cooldowns.get(i.user.id) || 0));
        if (wacht > 0) {
          return i.reply({
            content: `**Rustig aan.**\n> Je hebt net al een bestelling geplaatst. Probeer het over ${Math.ceil(wacht / 1000)} seconden opnieuw.`,
            ephemeral: true,
          });
        }

        const details = i.fields.getTextInputValue("details").trim();
        const extra = i.fields.getTextInputValue("extra")?.trim();
        const ref = maakRef();

        const embed = metLogo(
          new EmbedBuilder()
            .setColor(KLEUR)
            .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
            .setTitle("🛒 Nieuwe bestelling")
            .setDescription(
              `**${s.naam}** is besteld door <@${i.user.id}>.\n` +
                `*Accepteer om automatisch een ticket aan te maken, of wijs af met een reden.*`
            )
            .addFields(
              { name: F_KLANT, value: `<@${i.user.id}>`, inline: true },
              { name: F_DIENST, value: s.naam, inline: true },
              { name: F_PRIJS, value: s.prijs, inline: true },
              { name: F_BETAALD, value: betaalTekst(p), inline: true },
              { name: F_REF, value: `#${ref}`, inline: true },
              { name: F_DETAILS, value: quote(details) },
              ...(extra ? [{ name: F_EXTRA, value: quote(extra) }] : [])
            )
            .setTimestamp(),
          i.guild
        );
        const rij = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`o_accept_${i.user.id}`).setLabel("Accepteren").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`o_decline_${i.user.id}`).setLabel("Afwijzen").setStyle(ButtonStyle.Danger)
        );
        const ch = await client.channels.fetch(ORDERS_CHANNEL);
        await ch.send({
          content: STAFF_ROLE_ID ? `<@&${STAFF_ROLE_ID}> er is een nieuwe bestelling om te beoordelen.` : undefined,
          embeds: [embed],
          components: [rij],
          allowedMentions: { roles: STAFF_ROLE_ID ? [STAFF_ROLE_ID] : [], users: [] },
        });
        cooldowns.set(i.user.id, Date.now());

        const bevestiging = metLogo(
          new EmbedBuilder()
            .setColor(KLEUR)
            .setTitle("Bestelling doorgegeven")
            .setDescription(
              `Bedankt, we hebben je bestelling ontvangen.\n\n` +
                `> **Dienst:** ${s.naam}\n` +
                `> **Indicatie:** ${s.prijs}\n` +
                `> **Betaalmethode:** ${betaalTekst(p)}\n` +
                `> **Bestelnummer:** #${ref}\n\n` +
                `*Zodra een teamlid je bestelling accepteert, maken we een ticket voor je aan en krijg je een bericht (DM) van ons. Zorg dat je privéberichten van serverleden aan hebt staan.*`
            ),
          i.guild
        );
        // het keuzemenu vervangen door de bevestiging
        if (i.isFromMessage()) return i.update({ embeds: [bevestiging], components: [] });
        return i.reply({ embeds: [bevestiging], ephemeral: true });
      }

      // ===== Knoppen =====
      if (i.isButton()) {
        const id = i.customId;

        // bestelling accepteren / afwijzen (staff)
        if (id.startsWith("o_accept_") || id.startsWith("o_decline_")) {
          if (!isStaff(i)) return i.reply({ content: "Alleen staff kan dit doen.", ephemeral: true });
          const [, actie, userId] = id.split("_");
          if (actie === "accept") return accepteer(i, userId);

          // afwijzen: eerst een reden vragen
          const modal = new ModalBuilder().setCustomId(`o_reason_${userId}`).setTitle("Bestelling afwijzen");
          modal.addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId("reden")
                .setLabel("Reden van afwijzing")
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(500)
                .setRequired(true)
            )
          );
          return i.showModal(modal);
        }

        // ticketknoppen (staff)
        if (id.startsWith("t_")) {
          if (!isStaff(i)) return i.reply({ content: "Alleen staff kan dit doen.", ephemeral: true });

          if (id === "t_claim") {
            const oud = i.message.embeds[0];
            const velden = oud.fields.map((f) => ({
              name: f.name,
              value: f.name === F_BEHANDELD ? `<@${i.user.id}>` : f.value,
              inline: f.inline,
            }));
            const embed = EmbedBuilder.from(oud).setFields(velden);
            await i.update({ embeds: [embed], components: [ticketKnoppen(true)] });
            return i.channel.send({
              content: `<@${i.user.id}> behandelt dit ticket.`,
              allowedMentions: geenPings,
            });
          }

          if (id === "t_transcript") {
            await i.deferReply({ ephemeral: true });
            const bestand = await maakTranscript(i.channel);
            return i.editReply({ content: "Transcript tot nu toe:", files: [bestand] });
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
            content: "Hier is het transcript van je ticket:",
            files: [new AttachmentBuilder(bijlage.url, { name: bijlage.name })],
          });
        }
      }

      // ===== Afwijzing met reden =====
      if (i.isModalSubmit() && i.customId.startsWith("o_reason_")) {
        if (!isStaff(i)) return i.reply({ content: "Alleen staff kan dit doen.", ephemeral: true });
        const userId = i.customId.split("_")[2];
        const reden = i.fields.getTextInputValue("reden");
        const order = i.message.embeds[0];
        const dienst = veld(order, F_DIENST) || "je bestelling";
        const ref = refUit(order);

        const embed = EmbedBuilder.from(order)
          .setColor(ROOD)
          .addFields({ name: "Afgewezen", value: `Door <@${i.user.id}>\n**Reden**\n${quote(reden)}` });
        await i.update({ embeds: [embed], components: [] });

        const user = await client.users.fetch(userId).catch(() => null);
        const dm = metLogo(
          new EmbedBuilder()
            .setColor(ROOD)
            .setTitle("Bestelling afgewezen")
            .setDescription(
              `Helaas hebben we je bestelling voor **${dienst}** moeten afwijzen.\n\n` +
                (ref ? `> **Bestelnummer:** #${ref}\n\n` : "") +
                `**Reden**\n${quote(reden)}\n\n` +
                `*Heb je vragen of wil je de bestelling aanpassen? Maak dan een ticket aan in de server, dan helpen we je verder.*`
            ),
          i.guild
        );
        await user?.send({ embeds: [dm] }).catch(() => {});
        return;
      }

      // ===== Review versturen =====
      if (i.isModalSubmit() && i.customId === "r_modal") {
        const sterren = parseInt(i.fields.getTextInputValue("sterren"), 10);
        const tekst = i.fields.getTextInputValue("tekst");
        if (!(sterren >= 1 && sterren <= 5)) {
          return i.reply({ content: "Vul bij sterren een getal van 1 t/m 5 in.", ephemeral: true });
        }
        const ch = await client.channels.fetch(REVIEWS_CHANNEL);
        // let op: titel "Nieuwe review" en "n/5" worden door stats.js gelezen
        const embed = metLogo(
          new EmbedBuilder()
            .setColor(GEEL)
            .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
            .setTitle("Nieuwe review")
            .setDescription(`**${"★".repeat(sterren)}${"☆".repeat(5 - sterren)}**  ${sterren}/5\n\n${quote(tekst)}`)
            .setTimestamp(),
          ch.guild
        );
        await ch.send({ embeds: [embed], allowedMentions: geenPings });

        // review-knop weghalen zodat je maar één keer kunt reviewen
        if (i.isFromMessage()) {
          const rest = i.message.components[0].components
            .filter((c) => c.customId !== "r_review")
            .map((c) => ButtonBuilder.from(c));
          await i.update({ components: rest.length ? [new ActionRowBuilder().addComponents(rest)] : [] });
          return i.followUp("**Bedankt voor je review!**\n> Je feedback helpt ons om onze service te verbeteren.");
        }
        return i.reply("**Bedankt voor je review!**");
      }
    } catch (err) {
      console.error("[orders] fout:", err);
      const melding = { content: "Er ging iets mis.", ephemeral: true };
      if (i.replied || i.deferred) i.followUp(melding).catch(() => {});
      else if (i.reply) i.reply(melding).catch(() => {});
    }
  });
}
