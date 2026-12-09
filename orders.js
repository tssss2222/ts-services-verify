import {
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
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { cfg, laadCfg, saveCfg } from "./ticketcfg.js";

// ====== INSTELLEN ======
const ORDERS_CHANNEL = "1576724799495868536";   // nieuwe bestellingen (staff)
const LOG_CHANNEL = "1574186411270082680";      // logs + transcripts van gesloten tickets
const REVIEWS_CHANNEL = "1574521795367665664";  // reviews
const STAFF_ROLE_ID = "1574053745938014310";    // staff-rol: wordt getagd bij bestellingen en tickets
const TICKET_CATEGORY = "1574183173259005952";  // categorie waar de tickets in komen
const BESTEL_COOLDOWN_MS = 2 * 60_000;          // wachttijd tussen twee bestellingen van dezelfde klant
const PANEL_COMMAND = "!panel";                 // typ dit in een kanaal om het ticketpaneel neer te zetten
const MAX_MAND = 15;                            // maximaal aantal producten in één winkelmandje
const MAND_VERLOOP_MS = 60 * 60_000;            // winkelmandje wordt na 1 uur zonder activiteit leeggemaakt
const BANNER_URL = "https://raw.githubusercontent.com/tssss2222/ts-services-verify/main/ts-services-kerst-banner.gif";                          // makkelijkst: plak hier de link van de banner (zie uitleg), dan werkt het altijd
const BANNER_BESTAND = "ts-services-kerst-banner.gif"; // alternatief: dit bestand naast orders.js (of in de hoofdmap van de bot)

const KLEUR = 0x00bfff; // alle embeds
const GEEL = 0xfee75c;  // reviews
const GROEN = 0x57f287; // geaccepteerd
const ROOD = 0xed4245;  // afgewezen

// Categorieën in het paneel (aanpasbaar via staff-menu > Ticketsysteem)
export const CATEGORIES = [
  { key: "bestellen", naam: "Bestellen", kort: "Bestel een van onze diensten", uitleg: "Voor het bestellen van onze diensten.", emoji: "🛒" },
  { key: "vragen", naam: "Vragen", kort: "Stel je vraag aan ons team", uitleg: "Voor vragen, problemen of hulp.", emoji: "❓", extraLabel: "Onderwerp (optioneel)", extraHint: "Bijvoorbeeld: prijzen, levertijd, werkwijze" },
  { key: "partnerschap", naam: "Partnerschap", kort: "Samenwerken met TS SERVICES", uitleg: "Voor partnerships en samenwerkingen.", emoji: "🤝", extraLabel: "Link naar je server of project", extraHint: "Bijvoorbeeld: een Discord-uitnodiging of website" },
  { key: "overig", naam: "Overig", kort: "Iets anders? Dat kan hier", uitleg: "Voor andere vragen of verzoeken.", emoji: "💬", extraLabel: "Onderwerp (optioneel)", extraHint: "Waar gaat het ongeveer over?" },
];

// ===== WINKEL =====
// Opbouw: categorie -> product -> (hoeveelheid). Prijzen in CENTEN (€4,00 = 400).
// - product met "vanaf": vaste "vanaf"-prijs, klant krijgt een prijsopgave (bots, servers)
// - product met "opties": klant kiest een hoeveelheid met vaste prijs (social media)
// - product met "prijsTekst": geen prijs, alleen tekst ("in overleg")
// De naam van een categorie (bijv. "Instagram") komt voor de productnaam te staan: "Instagram Volgers".
const opt = (aantal, cents) => ({ aantal, cents });

export const SHOP = [
  {
    naam: "Custom Bots", emoji: "🤖", kort: "Eigen bot op maat",
    items: [
      { naam: "Small Custom Bot", kort: "Eigen bot met eigen naam en profielfoto", vanaf: 500 },
      { naam: "Large Custom Bot", kort: "Uitgebreid, meerdere systemen en automatiseringen", vanaf: 1500 },
      { naam: "Eigen script of systeem", kort: "Script of systeem op maat voor je bot", prijsTekst: "op basis van grootte", emoji: "📜" },
    ],
  },
  {
    naam: "Servers", emoji: "🏗️", kort: "Complete Discord-server inrichting",
    items: [
      { naam: "Starter Server", kort: "10-15 rollen en kanalen, basis machtigingen", vanaf: 400 },
      { naam: "Advanced Server", kort: "Welkomstbot, moderatiebot en automatisering", vanaf: 850 },
      { naam: "Premium Server", kort: "Ticketbot, verificatie en automod", vanaf: 1150 },
      { naam: "Ultimate Server", kort: "Alles erop en eraan, inclusief beveiliging", vanaf: 1500 },
    ],
  },
  {
    naam: "AI & Overig", emoji: "🧠", kort: "AI-systeem of iets anders",
    items: [
      { naam: "AI-systeem", kort: "AI in een eigen kanaal van jouw server", vanaf: 500, emoji: "🧠" },
      { naam: "Overig", kort: "Iets anders? Vertel ons wat je nodig hebt", prijsTekst: "in overleg", emoji: "💬" },
    ],
  },
  {
    // let op: het eerste blok in je lijst had geen naam, ik ging uit van TikTok. Pas de naam aan als dat niet klopt.
    naam: "TikTok", emoji: "🎵", kort: "Volgers, likes, saves en views",
    items: [
      { naam: "Volgers", eenheid: "volgers", opties: [opt(1000, 400), opt(2500, 1000), opt(5000, 2000), opt(10000, 4000)] },
      { naam: "Volgers Guaranteed", eenheid: "volgers", opties: [opt(1000, 650), opt(2500, 1625), opt(5000, 3250)] },
      { naam: "Likes", eenheid: "likes", opties: [opt(1000, 350), opt(2500, 875), opt(5000, 1750), opt(10000, 3500)] },
      { naam: "Saves", eenheid: "saves", opties: [opt(1000, 75), opt(2500, 188), opt(5000, 375), opt(10000, 750)] },
      { naam: "Views", eenheid: "views", opties: [opt(1000, 25), opt(5000, 125), opt(10000, 250), opt(25000, 625), opt(50000, 1250)] },
    ],
  },
  {
    naam: "Instagram", emoji: "📸", kort: "Volgers, likes en post views",
    items: [
      { naam: "Volgers", eenheid: "volgers", opties: [opt(1000, 250), opt(2500, 625), opt(5000, 1250), opt(10000, 2500)] },
      { naam: "Likes", eenheid: "likes", opties: [opt(1000, 150), opt(2500, 375), opt(5000, 750), opt(10000, 1500)] },
      { naam: "Real Volgers", eenheid: "volgers", opties: [opt(1000, 400), opt(2500, 1000), opt(5000, 2000)] },
      { naam: "Post Views", eenheid: "views", opties: [opt(1000, 25), opt(5000, 125), opt(10000, 250), opt(25000, 625), opt(50000, 1250)] },
    ],
  },
  {
    naam: "YouTube", emoji: "▶️", kort: "Views, likes en abonnees",
    items: [
      { naam: "Views", eenheid: "views", opties: [opt(1000, 275), opt(2500, 688), opt(5000, 1375), opt(10000, 2750)] },
      { naam: "Likes", eenheid: "likes", opties: [opt(1000, 200), opt(2500, 500), opt(5000, 1000), opt(10000, 2000)] },
      { naam: "Abonnees", eenheid: "abonnees", opties: [opt(1000, 50), opt(2500, 125), opt(5000, 250), opt(10000, 500)] },
    ],
  },
  {
    naam: "Twitch", emoji: "🟣", kort: "Volgers",
    items: [
      { naam: "Volgers", eenheid: "volgers", opties: [opt(100, 50), opt(250, 90), opt(500, 150), opt(1000, 250), opt(2500, 550), opt(5000, 950)] },
    ],
  },
  {
    naam: "Discord", emoji: "👥", kort: "Members voor je server",
    items: [
      { naam: "Members", eenheid: "members", opties: [opt(100, 130), opt(250, 200), opt(500, 400), opt(1000, 700)] },
    ],
  },
  {
    // let op: dit laatste blok had alleen een emoji (emoji_32), ik ging uit van Spotify (plays + saves). Pas de naam aan als dat niet klopt.
    naam: "Spotify", emoji: "🎧", kort: "Volgers, plays en saves",
    items: [
      { naam: "Volgers", eenheid: "volgers", opties: [opt(1000, 150), opt(2500, 375), opt(5000, 750), opt(10000, 1500)] },
      { naam: "Plays", eenheid: "plays", opties: [opt(1000, 150), opt(2500, 375), opt(5000, 750), opt(10000, 1500)] },
      { naam: "Saves", eenheid: "saves", opties: [opt(1000, 250), opt(2500, 625), opt(5000, 1250), opt(10000, 2500)] },
    ],
  },
];

// Betaalmethodes (eigen server-emoji's). Aan/uit zetten gaat via staff-menu > Ticketsysteem.
export const PAYMENTS = [
  { key: "paypal", naam: "PayPal", emoji: { name: "emoji_7", id: "1574050707835981936" }, tekst: "<:emoji_7:1574050707835981936>" },
  { key: "tikkie", naam: "Tikkie", emoji: { name: "emoji_5", id: "1574020607492882544" }, tekst: "<:emoji_5:1574020607492882544>" },
  { key: "gift", naam: "Discord Gift", emoji: { name: "emoji_5", id: "1574020558671183963" }, tekst: "<:emoji_5:1574020558671183963>" },
  { key: "giftcard", naam: "Giftcard", emoji: { name: "emoji_4", id: "1574020327913295902" }, tekst: "<:emoji_4:1574020327913295902>" },
];
// =======================

// ----- instellingen uit het staff-menu (ticketcfg.js) -----
export const naarEmoji = (e) => {
  const m = /^<(a?):(\w+):(\d+)>$/.exec(String(e || ""));
  return m ? { name: m[2], id: m[3], animated: m[1] === "a" } : e || "💳";
};
export const alleBetalingen = () => [
  ...PAYMENTS,
  ...cfg.customPayments.map((p) => ({ key: p.key, naam: p.naam, emoji: naarEmoji(p.emoji), tekst: p.emoji || "💳" })),
];
const betalingen = () => alleBetalingen().filter((p) => !cfg.paymentsOff.includes(p.key));
export const alleCats = () => [
  ...CATEGORIES.map((c) => ({ ...c, ...(cfg.catOverride[c.key] || {}) })),
  ...cfg.customCats.map((c) => ({ extraLabel: "Onderwerp (optioneel)", extraHint: "Waar gaat het ongeveer over?", ...c })),
];
const cats = () => alleCats().filter((c) => !cfg.catsOff.includes(c.key));
const shopZichtbaar = (c) => !cfg.shopOff.includes(c.naam);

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
const F_VOORTGANG = "Voortgang";
const F_PRODUCTEN = "Producten"; // nieuw: volledige lijst uit het winkelmandje

const cooldowns = new Map(); // userId -> tijdstip laatste bestelling
const manden = new Map();    // userId -> { items: [...], tijd } (winkelmandjes, alleen in het geheugen)

setInterval(() => {
  const nu = Date.now();
  for (const [id, m] of manden) if (nu - m.tijd > MAND_VERLOOP_MS) manden.delete(id);
}, 10 * 60_000).unref();

const haalMand = (userId) => {
  let m = manden.get(userId);
  if (!m) {
    m = { items: [], tijd: Date.now() };
    manden.set(userId, m);
  }
  m.tijd = Date.now();
  return m.items;
};

// staff = "Berichten beheren" of de staff-rol (STAFF_ROLE_ID)
const isStaff = (i) => {
  if (i.memberPermissions?.has(P.ManageMessages)) return true;
  if (!STAFF_ROLE_ID) return false;
  const rollen = i.member?.roles;
  // roles is een RoleManager (met cache) of een array met rol-id's, afhankelijk van of de server in de cache zit
  return Array.isArray(rollen) ? rollen.includes(STAFF_ROLE_ID) : Boolean(rollen?.cache?.has(STAFF_ROLE_ID));
};
const veld = (embed, naam) => embed?.fields?.find((f) => f.name === naam)?.value;
const quote = (tekst) => `> ${tekst.replace(/\n/g, "\n> ")}`.slice(0, 1000);
const tijd = (d) =>
  d.toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "short", timeStyle: "medium" });
const maakRef = () => Date.now().toString(36).slice(-5).toUpperCase();
const refUit = (embed) => veld(embed, F_REF)?.replace("#", "");
const betaalTekst = (p) => `${p.tekst} ${p.naam}`;
// kanaalnaam: kleine letters, cijfers en streepjes (bijv. "Small Custom Bot" -> "small-custom-bot")
const slug = (t) =>
  String(t || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

// ----- prijzen en winkelmandje -----
const eur = (c) => "€" + (c / 100).toFixed(2).replace(".", ",");
const eurKort = (c) => (c % 100 === 0 ? `€${c / 100}` : eur(c));
const getal = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

const prijsTekst = (it) => {
  if (it.opties) return `vanaf ${eur(Math.min(...it.opties.map((o) => o.cents)))}`;
  if (it.vanaf != null) return `vanaf ${eurKort(it.vanaf)}`;
  return it.prijsTekst || "in overleg";
};

const regelTekst = (m) => `• **${m.naam}**${m.aantal ? ` · ${getal(m.aantal)}` : ""} — ${m.prijs}`;

const mandSamenvatting = (mand) => {
  const totaal = mand.reduce((s, m) => s + (m.cents || 0), 0);
  const indicatief = mand.some((m) => m.indicatief);
  const regels = mand.map(regelTekst).join("\n");
  const totaalTekst =
    totaal <= 0 ? "Totaal: op prijsopgave" : indicatief ? `Totaal vanaf ${eur(totaal)}` : `Totaal: ${eur(totaal)}`;
  const notitie = indicatief ? `*Voor producten met een "vanaf"-prijs krijg je vooraf een prijsopgave.*` : "";
  return { regels, totaalTekst, notitie };
};

// naam van de bestelling voor in de embed/ticket (bij meerdere producten: "Winkelmandje (3 producten)")
const bestelNaam = (mand) =>
  mand.length === 1
    ? `${mand[0].naam}${mand[0].aantal ? ` · ${getal(mand[0].aantal)}` : ""}`
    : `Winkelmandje (${mand.length} producten)`;

const ticketKnoppen = (behandeld) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("t_claim").setLabel("Behandelen").setStyle(ButtonStyle.Success).setDisabled(behandeld),
    new ButtonBuilder().setCustomId("t_close").setLabel("Sluiten").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("t_transcript").setLabel("Transcript").setStyle(ButtonStyle.Secondary)
  );

// ----- voortgang van een bestelling -----
const STATUSSEN = [
  { key: "ontvangen", naam: "Ontvangen", emoji: "📥", kort: "We hebben je bestelling ontvangen" },
  { key: "behandeling", naam: "In behandeling", emoji: "🔍", kort: "We bekijken je wensen en plannen het in" },
  { key: "bezig", naam: "Bezig", emoji: "🔨", kort: "We zijn er volop mee aan de slag" },
  { key: "bijnaklaar", naam: "Bijna klaar", emoji: "⏳", kort: "Nog een laatste controle en afwerking" },
  { key: "klaar", naam: "Klaar", emoji: "✅", kort: "Je bestelling is af" },
];
const voortgangTekst = (stap) => {
  const s = STATUSSEN[stap];
  const pct = Math.round(((stap + 1) / STATUSSEN.length) * 100);
  return `${"▰".repeat(stap + 1)}${"▱".repeat(STATUSSEN.length - stap - 1)}  ${pct}%\n${s.emoji} ${s.naam}`;
};
// huidige stap teruggelezen uit de embed (null = geen bestelling, dus geen voortgang)
const stapUit = (embed) => {
  const w = veld(embed, F_VOORTGANG);
  if (!w) return null;
  return Math.max(0, (w.match(/▰/g) || []).length - 1);
};
const statusMenu = (stap) =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("t_status")
      .setPlaceholder("Voortgang bijwerken (staff)")
      .addOptions(
        STATUSSEN.map((s, idx) => ({
          label: s.naam,
          value: s.key,
          description: s.kort.slice(0, 55),
          emoji: s.emoji,
          default: idx === stap,
        }))
      )
  );
const ticketRijen = (behandeld, stap) => [ticketKnoppen(behandeld), ...(stap === null ? [] : [statusMenu(stap)])];

// ----- paneel -----
const panelMenu = () =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("p_select")
      .setPlaceholder("Kies een categorie")
      .addOptions(
        cats().map((c) => ({
          label: c.naam,
          value: c.key,
          description: c.kort.slice(0, 55),
          emoji: naarEmoji(c.emoji),
        }))
      )
  );

// banner onder het paneel (alleen als het bestand naast orders.js staat)
const bannerBestand = () => {
  const kandidaten = [
    fileURLToPath(new URL(BANNER_BESTAND, import.meta.url)), // naast orders.js
    join(process.cwd(), BANNER_BESTAND),                     // hoofdmap van de bot
  ];
  const pad = kandidaten.find((k) => existsSync(k));
  if (!pad) {
    console.warn("[orders] Banner niet gevonden. Gezocht op:\n  " + kandidaten.join("\n  "));
    return null;
  }
  return new AttachmentBuilder(pad, { name: BANNER_BESTAND });
};

const panelEmbed = (metBanner) => {
  const embed = new EmbedBuilder()
    .setColor(KLEUR)
    .setTitle(cfg.panel.title || "<:emoji_2:1573846052879212544> Ticket Panel")
    .setDescription(
      (cfg.panel.intro ||
        `> Welkom bij de ticketservice van **TS SERVICES**!\n` +
          `> \n` +
          `> Heb je een vraag, wil je een bestelling plaatsen of heb je hulp nodig? Open hieronder eenvoudig een ticket.`) +
        `\n\n` +
        cats().map((c) => `**${c.naam}**\n${c.uitleg}`).join("\n\n") +
        `\n\n` +
        (cfg.panel.outro || `> Kies hieronder het juiste ticket en ons team helpt je zo snel mogelijk!`)
    );
  if (BANNER_URL) embed.setImage(BANNER_URL);
  else if (metBanner) embed.setImage(`attachment://${BANNER_BESTAND}`);
  return embed;
};

// complete paneelbericht (wordt ook door ticketgen.js gebruikt om het paneel te plaatsen/verversen)
export const panelPayload = () => {
  const banner = BANNER_URL ? null : bannerBestand();
  return { embeds: [panelEmbed(Boolean(banner))], components: [panelMenu()], files: banner ? [banner] : [] };
};

// ----- winkel: schermen (alles ephemeral, wordt steeds bijgewerkt) -----
const winkelEmbed = (i) =>
  new EmbedBuilder().setColor(KLEUR).setAuthor({ name: "TS SERVICES", iconURL: i.guild?.iconURL() ?? undefined });

const catMenu = () =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("s_cat")
      .setPlaceholder("Kies een categorie")
      .addOptions(
        SHOP.map((c, idx) => ({ c, idx }))
          .filter(({ c }) => shopZichtbaar(c))
          .map(({ c, idx }) => ({
            label: c.naam,
            value: String(idx),
            description: c.kort.slice(0, 100),
            emoji: c.emoji,
          }))
      )
  );

const terugRij = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("s_back").setLabel("Terug").setEmoji("⬅️").setStyle(ButtonStyle.Secondary)
  );

const mandKnopLabel = (n) => `Winkelmandje (${n})`;

// scherm 1: categorie kiezen
const catView = (i) => {
  const n = manden.get(i.user.id)?.items.length || 0;
  const embed = winkelEmbed(i)
    .setTitle("Bestelling plaatsen")
    .setDescription(
      `**Kies hieronder een categorie.**\n\n` +
        `> Kies je product en voeg het toe aan je winkelmandje. Je kunt zoveel producten toevoegen als je wilt.\n` +
        `> Aan het einde kies je je betaalmethode en plaats je alles in één keer als bestelling.\n` +
        `> Een teamlid beoordeelt je bestelling, daarna maken we een privéticket voor je aan.\n\n` +
        `*Producten met "vanaf" krijgen vooraf een prijsopgave op basis van je wensen.*`
    );
  const rijen = [catMenu()];
  if (n) {
    rijen.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("c_show").setLabel(mandKnopLabel(n)).setEmoji("🛒").setStyle(ButtonStyle.Primary)
      )
    );
  }
  return { embeds: [embed], components: rijen };
};

// scherm 2: product kiezen binnen een categorie
const itemView = (i, ci) => {
  const c = SHOP[ci];
  const embed = winkelEmbed(i)
    .setTitle(`${c.emoji} ${c.naam}`)
    .setDescription(
      `**Kies een product.**\n\n` +
        c.items.map((it) => `> **${it.naam}** · ${prijsTekst(it)}${it.kort ? `\n> ${it.kort}` : ""}`).join("\n\n")
    );
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`s_item_${ci}`)
    .setPlaceholder("Kies een product")
    .addOptions(
      c.items.map((it, idx) => ({
        label: it.naam,
        value: String(idx),
        description: `${prijsTekst(it)}${it.kort ? ` · ${it.kort}` : ""}`.slice(0, 100),
        emoji: it.emoji || c.emoji,
      }))
    );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), terugRij()] };
};

// scherm 3: hoeveelheid kiezen (alleen voor producten met opties)
const optView = (i, ci, ii) => {
  const c = SHOP[ci];
  const it = c.items[ii];
  const embed = winkelEmbed(i)
    .setTitle(`${c.emoji} ${c.naam} ${it.naam}`)
    .setDescription(
      `**Kies een hoeveelheid.**\n\n` + it.opties.map((o) => `> **${getal(o.aantal)}** ${it.eenheid} · ${eur(o.cents)}`).join("\n")
    );
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`s_opt_${ci}_${ii}`)
    .setPlaceholder("Kies een hoeveelheid")
    .addOptions(
      it.opties.map((o, idx) => ({
        label: `${getal(o.aantal)} ${it.eenheid}`,
        value: String(idx),
        description: eur(o.cents),
        emoji: it.emoji || c.emoji,
      }))
    );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), terugRij()] };
};

// scherm 4: winkelmandje met knoppen Meer bestellen / Bestellen
const mandView = (i, melding) => {
  const mand = haalMand(i.user.id);
  if (!mand.length) {
    const embed = winkelEmbed(i)
      .setTitle("🛒 Winkelmandje")
      .setDescription(`${melding ? `${melding}\n\n` : ""}Je winkelmandje is leeg.\n\n*Kies hieronder een categorie om te beginnen.*`);
    return { embeds: [embed], components: [catMenu()] };
  }
  const s = mandSamenvatting(mand);
  const embed = winkelEmbed(i)
    .setTitle("🛒 Jouw winkelmandje")
    .setDescription(
      (melding ? `${melding}\n\n` : "") +
        `${s.regels}\n\n**${s.totaalTekst}**\n${s.notitie ? `${s.notitie}\n` : ""}\n` +
        `*Wil je nog iets toevoegen? Kies **Meer bestellen**. Klaar? Kies **Bestellen**.*`
    );
  const rij = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("c_more").setLabel("Meer bestellen").setEmoji("➕").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("c_checkout").setLabel("Bestellen").setEmoji("✅").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("c_undo").setLabel("Laatste weghalen").setEmoji("↩️").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("c_clear").setLabel("Leegmaken").setEmoji("🗑️").setStyle(ButtonStyle.Danger)
  );
  return { embeds: [embed], components: [rij] };
};

const betaalMenu = () =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("c_pay")
      .setPlaceholder("Kies je betaalmethode")
      .addOptions(
        betalingen().map((p) => ({
          label: p.naam,
          value: p.key,
          emoji: p.emoji,
        }))
      )
  );

// scherm 5: betaalmethode kiezen (laatste stap voor de bestelling)
const betaalView = (i) => {
  const mand = haalMand(i.user.id);
  if (!mand.length) return mandView(i);
  const s = mandSamenvatting(mand);
  const embed = winkelEmbed(i)
    .setTitle("Kies je betaalmethode")
    .setDescription(
      `**Jouw bestelling**\n${s.regels}\n\n**${s.totaalTekst}**\n${s.notitie ? `${s.notitie}\n` : ""}\n` +
        `**Hoe wil je betalen?**\n` +
        betalingen().map((p) => `> ${betaalTekst(p)}`).join("\n") +
        `\n\n*Na je keuze vul je kort in wat je precies wilt, daarna plaatsen we je bestelling.*`
    );
  const terug = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("c_show").setLabel("Terug naar winkelmandje").setEmoji("⬅️").setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [betaalMenu(), terug] };
};

// product aan het mandje toevoegen
const voegToe = (i, ci, ii, oi) => {
  const c = SHOP[ci];
  const it = c?.items[ii];
  if (!it) return i.reply({ content: "Dit product bestaat niet meer, begin opnieuw via het paneel.", ephemeral: true });

  const mand = haalMand(i.user.id);
  if (mand.length >= MAX_MAND) {
    return i.update(mandView(i, `⚠️ Je winkelmandje zit vol (maximaal ${MAX_MAND} producten). Plaats eerst je bestelling.`));
  }

  let m;
  if (it.opties) {
    const o = it.opties[oi];
    if (!o) return i.reply({ content: "Deze hoeveelheid bestaat niet meer, begin opnieuw via het paneel.", ephemeral: true });
    m = { naam: `${c.naam} ${it.naam}`, aantal: o.aantal, cents: o.cents, prijs: eur(o.cents), indicatief: false };
  } else {
    m = { naam: it.naam, aantal: null, cents: it.vanaf ?? null, prijs: prijsTekst(it), indicatief: true };
  }
  mand.push(m);
  return i.update(mandView(i, `✅ **${m.naam}${m.aantal ? ` · ${getal(m.aantal)}` : ""}** is toegevoegd.`));
};

// na een gekozen product: eerst hoeveelheid vragen of direct toevoegen
const kiesItem = (i, ci, ii) => {
  const it = SHOP[ci]?.items[ii];
  if (!it) return i.reply({ content: "Dit product bestaat niet meer, begin opnieuw via het paneel.", ephemeral: true });
  if (it.opties) return i.update(optView(i, ci, ii));
  return voegToe(i, ci, ii, null);
};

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
  // oude slash-commands (/bestel en /review) opruimen, alles gaat nu via het paneel
  client.once("clientReady", async () => {
    try {
      const bestaand = await client.application.commands.fetch();
      for (const c of bestaand.values()) {
        if (c.name === "bestel" || (c.name === "review" && c.description === "Laat een review achter")) {
          await c.delete().catch(() => {});
        }
      }
      console.log("[orders] Ticketsysteem actief, gebruik " + PANEL_COMMAND + " om het paneel te plaatsen");
    } catch (err) {
      console.error("[orders] Opruimen oude commands mislukt:", err);
    }
  });

  // heeft deze gebruiker al een open ticket?
  const openTicket = (guild, userId) =>
    guild.channels.cache.find((c) => c.parentId === TICKET_CATEGORY && c.topic?.split(":")[1] === userId);

  const alOpen = (open) => ({
    content: `**Je hebt al een open ticket.**\n> Ga naar ${open} om verder te gaan. Pas als dat ticket gesloten is kun je een nieuw ticket maken.`,
    ephemeral: true,
  });

  // ===== Ticket aanmaken (gedeeld door bestellingen en andere categorieën) =====
  async function maakTicket({ guild, user, basisRechten, dienst, details, extra, betaald, ref, bestelling, producten }) {
    const userId = user.id;
    const rechten = basisRechten
      .filter((o) => ![guild.id, userId, client.user.id, STAFF_ROLE_ID].includes(o.id))
      .map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }));
    rechten.push(
      { id: guild.id, deny: [P.ViewChannel] },
      { id: userId, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks] },
      {
        id: client.user.id,
        allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks, P.ManageChannels],
      }
    );
    if (STAFF_ROLE_ID) {
      rechten.push({ id: STAFF_ROLE_ID, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles] });
    }

    const channel = await guild.channels.create({
      name: `${slug(dienst) || "ticket"}-${slug(user.username) || "klant"}`.slice(0, 90), // onderwerp-gebruiker
      type: ChannelType.GuildText,
      parent: TICKET_CATEGORY || undefined,
      topic: `ticket:${userId}`,
      permissionOverwrites: rechten,
    });

    const uitleg = bestelling
      ? `> Een teamlid pakt je bestelling zo snel mogelijk op.\n` +
        `> Daarna bespreken we samen je wensen en sturen we je een prijsopgave.`
      : `> Een teamlid pakt je ticket zo snel mogelijk op.\n` +
        `> Stuur gerust extra informatie of afbeeldingen hier in het ticket.`;

    const ticketEmbed = new EmbedBuilder()
      .setColor(KLEUR)
      .setAuthor({ name: user.username, iconURL: user.displayAvatarURL() })
      .setTitle(`🎫 Ticket · ${dienst}`)
      .setDescription(`Welkom in je ticket, <@${userId}>.\n\n**Hoe gaat het nu verder?**\n${uitleg}`)
      .addFields(
        { name: F_KLANT, value: `<@${userId}>`, inline: true },
        { name: F_DIENST, value: dienst, inline: true },
        { name: F_BEHANDELD, value: "*Nog niemand*", inline: true },
        ...(betaald ? [{ name: F_BETAALD, value: betaald, inline: true }] : []),
        ...(ref ? [{ name: F_REF, value: `#${ref}`, inline: true }] : []),
        ...(bestelling ? [{ name: F_VOORTGANG, value: voortgangTekst(0) }] : []),
        ...(producten ? [{ name: F_PRODUCTEN, value: producten }] : []),
        { name: F_DETAILS, value: details || "-" },
        ...(extra ? [{ name: F_EXTRA, value: extra }] : [])
      )
      .setTimestamp();

    await channel.send({
      content: STAFF_ROLE_ID
        ? `<@&${STAFF_ROLE_ID}> er staat een nieuw ticket klaar om te behandelen.\n<@${userId}>`
        : `<@${userId}>`,
      embeds: [ticketEmbed],
      components: ticketRijen(false, bestelling ? 0 : null),
      allowedMentions: { users: [userId], roles: STAFF_ROLE_ID ? [STAFF_ROLE_ID] : [] },
    });
    return channel;
  }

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

      const dienst = veld(order, F_DIENST) || "-";
      const ref = refUit(order);
      const producten = veld(order, F_PRODUCTEN);
      const channel = await maakTicket({
        guild: i.guild,
        user,
        basisRechten: [...i.channel.permissionOverwrites.cache.values()], // zelfde staff-rechten als #bestellingen
        dienst,
        details: veld(order, F_DETAILS),
        extra: veld(order, F_EXTRA),
        betaald: veld(order, F_BETAALD),
        ref,
        bestelling: true,
        producten,
      });

      const bijgewerkt = EmbedBuilder.from(order)
        .setColor(GROEN)
        .addFields({ name: "Geaccepteerd", value: `Door <@${i.user.id}>\nTicket: ${channel}` });
      await i.editReply({ embeds: [bijgewerkt], components: [] });

      const dm = new EmbedBuilder()
        .setColor(GROEN)
        .setTitle("Bestelling geaccepteerd")
        .setDescription(
          `Goed nieuws, je bestelling voor **${dienst}** is geaccepteerd.\n\n` +
            (producten ? `${producten}\n\n` : "") +
            `> Er is een ticket voor je aangemaakt: ${channel}\n` +
            `> Een teamlid neemt daar zo contact met je op.\n` +
            (ref ? `> **Bestelnummer:** #${ref}\n` : "") +
            `\n*Heb je alvast aanvullende wensen? Zet die gerust in je ticket.*`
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
    const logEmbed = new EmbedBuilder()
      .setColor(KLEUR)
      .setTitle("Ticket gesloten")
      .setDescription(`Het ticket **#${channel.name}** is gesloten.\n*Het volledige transcript staat als bijlage bij dit bericht.*`)
      .addFields(
        { name: F_KLANT, value: eigenaarId ? `<@${eigenaarId}>` : "onbekend", inline: true },
        { name: F_DIENST, value: veld(oud, F_DIENST) || "-", inline: true },
        { name: F_BEHANDELD, value: veld(oud, F_BEHANDELD) || "-", inline: true },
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
          .setColor(KLEUR)
          .setTitle("Bedankt voor je bericht")
          .setDescription(
            `Je ticket bij **TS SERVICES** is gesloten.\n\n` +
              `> Wat vond je van onze service?\n` +
              `> Met een korte review help je ons en andere klanten enorm.\n\n` +
              `*Klik hieronder op de knop om een review achter te laten. Je kunt hier ook een transcript van je ticket opvragen.*`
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

  // ===== !panel: paneel neerzetten =====
  client.on("messageCreate", async (m) => {
    try {
      if (m.author.bot || !m.guild) return;
      if (m.content.trim().toLowerCase() !== PANEL_COMMAND) return;
      if (!m.member?.permissions.has(P.ManageGuild)) return;
      await laadCfg();
      await m.delete().catch(() => {});
      const bericht = await m.channel.send(panelPayload());
      // onthouden, zodat het staff-menu dit paneel kan verversen
      cfg.panelMsg = { channelId: m.channel.id, messageId: bericht.id };
      await saveCfg();
    } catch (err) {
      console.error("[orders] Paneel plaatsen mislukt:", err);
    }
  });

  client.on("interactionCreate", async (i) => {
    try {
      await laadCfg();

      // ===== Paneel: categorie gekozen =====
      if (i.isStringSelectMenu() && i.customId === "p_select") {
        const c = cats().find((x) => x.key === i.values[0]);
        // keuze in het paneel weer leeg maken, zodat het menu steeds opnieuw bruikbaar is
        const reset = () => i.message.edit({ components: [panelMenu()] }).catch(() => {});

        if (!c || !i.guild) {
          await i.reply({ content: "Er ging iets mis, probeer het opnieuw.", ephemeral: true });
          return reset();
        }

        // maar één open ticket tegelijk
        const open = openTicket(i.guild, i.user.id);
        if (open) {
          await i.reply(alOpen(open));
          return reset();
        }

        // Bestellen: winkel openen (categorie -> product -> hoeveelheid -> winkelmandje)
        if (c.key === "bestellen") {
          await i.reply({ ...catView(i), ephemeral: true });
          return reset();
        }

        // Vragen, Partnerschap, Overig en eigen categorieën: formulier openen
        const modal = new ModalBuilder().setCustomId(`p_modal_${c.key}`).setTitle(c.naam.slice(0, 45));
        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("details")
              .setLabel("Waar kunnen we je mee helpen?")
              .setPlaceholder("Beschrijf zo duidelijk mogelijk waar het over gaat")
              .setStyle(TextInputStyle.Paragraph)
              .setMinLength(10)
              .setMaxLength(1000)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("extra")
              .setLabel((c.extraLabel || "Onderwerp (optioneel)").slice(0, 45))
              .setPlaceholder((c.extraHint || "Waar gaat het ongeveer over?").slice(0, 100))
              .setStyle(TextInputStyle.Short)
              .setMaxLength(200)
              .setRequired(c.key === "partnerschap" || Boolean(c.extraVerplicht))
          )
        );
        await i.showModal(modal);
        return reset();
      }

      // ===== Formulier Vragen / Partnerschap / Overig / eigen: direct ticket maken =====
      if (i.isModalSubmit() && i.customId.startsWith("p_modal_")) {
        const c = cats().find((x) => x.key === i.customId.slice("p_modal_".length));
        if (!c || !i.guild) return i.reply({ content: "Er ging iets mis, probeer het opnieuw.", ephemeral: true });

        const open = openTicket(i.guild, i.user.id);
        if (open) return i.reply(alOpen(open));

        await i.deferReply({ ephemeral: true });
        const details = i.fields.getTextInputValue("details").trim();
        const extra = i.fields.getTextInputValue("extra")?.trim();

        const categorie = await i.guild.channels.fetch(TICKET_CATEGORY).catch(() => null);
        const channel = await maakTicket({
          guild: i.guild,
          user: i.user,
          basisRechten: categorie ? [...categorie.permissionOverwrites.cache.values()] : [],
          dienst: c.naam,
          details: quote(details),
          extra: extra ? quote(extra) : null,
          bestelling: false,
        });

        const bevestiging = new EmbedBuilder()
          .setColor(KLEUR)
          .setTitle("Ticket aangemaakt")
          .setDescription(
            `Bedankt, we hebben een ticket voor je gemaakt.\n\n` +
              `> **Categorie:** ${c.naam}\n` +
              `> **Ticket:** ${channel}\n\n` +
              `*Een teamlid neemt daar zo contact met je op.*`
          );
        return i.editReply({ embeds: [bevestiging] });
      }

      // ===== Winkel: categorie gekozen =====
      if (i.isStringSelectMenu() && i.customId === "s_cat") {
        const ci = parseInt(i.values[0], 10);
        if (!SHOP[ci] || !shopZichtbaar(SHOP[ci])) {
          return i.reply({ content: "Deze categorie bestaat niet meer, begin opnieuw via het paneel.", ephemeral: true });
        }
        // categorie met maar één product (Twitch, Discord): direct door naar de hoeveelheid
        if (SHOP[ci].items.length === 1) return kiesItem(i, ci, 0);
        return i.update(itemView(i, ci));
      }

      // ===== Winkel: product gekozen =====
      if (i.isStringSelectMenu() && i.customId.startsWith("s_item_")) {
        const ci = parseInt(i.customId.split("_")[2], 10);
        return kiesItem(i, ci, parseInt(i.values[0], 10));
      }

      // ===== Winkel: hoeveelheid gekozen =====
      if (i.isStringSelectMenu() && i.customId.startsWith("s_opt_")) {
        const [, , ci, ii] = i.customId.split("_");
        return voegToe(i, parseInt(ci, 10), parseInt(ii, 10), parseInt(i.values[0], 10));
      }

      // ===== Betaalmethode gekozen: formulier openen =====
      if (i.isStringSelectMenu() && i.customId === "c_pay") {
        const p = betalingen().find((x) => x.key === i.values[0]);
        if (!p) return i.reply({ content: "Deze betaalmethode is niet meer beschikbaar, begin opnieuw via het paneel.", ephemeral: true });
        if (!haalMand(i.user.id).length) return i.update(mandView(i));

        const modal = new ModalBuilder().setCustomId(`c_modal_${p.key}`).setTitle("Bestelling plaatsen");
        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("details")
              .setLabel("Wat wil je precies?")
              .setPlaceholder("Beschrijf je wensen. Bij social media: link of gebruikersnaam per product")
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
      if (i.isModalSubmit() && i.customId.startsWith("c_modal_")) {
        const p = betalingen().find((x) => x.key === i.customId.slice("c_modal_".length));
        if (!p) return i.reply({ content: "Deze betaalmethode is niet meer beschikbaar, begin opnieuw via het paneel.", ephemeral: true });

        const mand = [...haalMand(i.user.id)];
        if (!mand.length) {
          return i.reply({ content: "Je winkelmandje is leeg of verlopen, begin opnieuw via het paneel.", ephemeral: true });
        }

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
        const s = mandSamenvatting(mand);
        const dienst = bestelNaam(mand);

        const embed = new EmbedBuilder()
          .setColor(KLEUR)
          .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
          .setTitle("🛒 Nieuwe bestelling")
          .setDescription(
            `**${dienst}** is besteld door <@${i.user.id}>.\n` +
              `*Accepteer om automatisch een ticket aan te maken, of wijs af met een reden.*`
          )
          .addFields(
            { name: F_KLANT, value: `<@${i.user.id}>`, inline: true },
            { name: F_DIENST, value: dienst.slice(0, 1024), inline: true },
            { name: F_PRIJS, value: s.totaalTekst.replace(/^Totaal:? ?/, "") || "op prijsopgave", inline: true },
            { name: F_BETAALD, value: betaalTekst(p), inline: true },
            { name: F_REF, value: `#${ref}`, inline: true },
            { name: F_PRODUCTEN, value: s.regels.slice(0, 1024) },
            { name: F_DETAILS, value: quote(details) },
            ...(extra ? [{ name: F_EXTRA, value: quote(extra) }] : [])
          )
          .setTimestamp();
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
        manden.delete(i.user.id); // mandje leeg na het plaatsen

        const bevestiging = new EmbedBuilder()
          .setColor(KLEUR)
          .setTitle("Bestelling doorgegeven")
          .setDescription(
            `Bedankt, we hebben je bestelling ontvangen.\n\n` +
              `${s.regels}\n\n` +
              `> **${s.totaalTekst}**\n` +
              `> **Betaalmethode:** ${betaalTekst(p)}\n` +
              `> **Bestelnummer:** #${ref}\n\n` +
              `*Zodra een teamlid je bestelling accepteert, maken we een ticket voor je aan en krijg je een bericht (DM) van ons. Zorg dat je privéberichten van serverleden aan hebt staan.*`
          );
        // het winkelscherm vervangen door de bevestiging
        if (i.isFromMessage()) return i.update({ embeds: [bevestiging], components: [] });
        return i.reply({ embeds: [bevestiging], ephemeral: true });
      }

      // ===== Staff werkt de voortgang van een bestelling bij =====
      if (i.isStringSelectMenu() && i.customId === "t_status") {
        if (!isStaff(i)) return i.reply({ content: "Alleen staff kan dit doen.", ephemeral: true });
        const stap = STATUSSEN.findIndex((x) => x.key === i.values[0]);
        if (stap < 0) return i.reply({ content: "Onbekende status.", ephemeral: true });

        const oud = i.message.embeds[0];
        const velden = oud.fields.map((f) => ({
          name: f.name,
          value: f.name === F_VOORTGANG ? voortgangTekst(stap) : f.value,
          inline: f.inline,
        }));
        const embed = EmbedBuilder.from(oud).setFields(velden);
        const behandeld = Boolean(i.message.components[0]?.components?.[0]?.disabled);
        await i.update({ embeds: [embed], components: ticketRijen(behandeld, stap) });

        const st = STATUSSEN[stap];
        await i.channel.send({
          content: `${st.emoji} Status bijgewerkt naar **${st.naam}** door <@${i.user.id}>.`,
          allowedMentions: geenPings,
        });

        // klant krijgt dezelfde voortgang in de DM
        const eigenaarId = i.channel.topic?.match(/^ticket:(\d+)/)?.[1];
        const user = eigenaarId ? await client.users.fetch(eigenaarId).catch(() => null) : null;
        if (user) {
          const dienst = veld(oud, F_DIENST) || "je bestelling";
          const ref = refUit(oud);
          const dm = new EmbedBuilder()
            .setColor(KLEUR)
            .setTitle("Voortgang van je bestelling")
            .setDescription(
              `Er is een update voor je bestelling **${dienst}**.\n\n` +
                `${voortgangTekst(stap)}\n> ${st.kort}\n\n` +
                `> **Ticket:** ${i.channel}\n` +
                (ref ? `> **Bestelnummer:** #${ref}\n` : "") +
                (stap === STATUSSEN.length - 1
                  ? `\n*Je bestelling is klaar. Heb je nog vragen? Stuur ze gerust in je ticket.*`
                  : `\n*We houden je op de hoogte.*`)
            );
          await user.send({ embeds: [dm] }).catch(() => {}); // DM's staan soms uit
        }
        return;
      }

      // ===== Knoppen =====
      if (i.isButton()) {
        const id = i.customId;

        // winkel: terug / meer bestellen / mandje / bestellen
        if (id === "s_back" || id === "c_more") return i.update(catView(i));
        if (id === "c_show") return i.update(mandView(i));
        if (id === "c_undo") {
          const mand = haalMand(i.user.id);
          const weg = mand.pop();
          return i.update(mandView(i, weg ? `↩️ **${weg.naam}${weg.aantal ? ` · ${getal(weg.aantal)}` : ""}** is weggehaald.` : undefined));
        }
        if (id === "c_clear") {
          manden.delete(i.user.id);
          return i.update(mandView(i, "🗑️ Je winkelmandje is leeggemaakt."));
        }
        if (id === "c_checkout") {
          if (!haalMand(i.user.id).length) return i.update(mandView(i));
          return i.update(betaalView(i));
        }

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
            await i.update({ embeds: [embed], components: ticketRijen(true, stapUit(oud)) });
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
        const dm = new EmbedBuilder()
          .setColor(ROOD)
          .setTitle("Bestelling afgewezen")
          .setDescription(
            `Helaas hebben we je bestelling voor **${dienst}** moeten afwijzen.\n\n` +
              (ref ? `> **Bestelnummer:** #${ref}\n\n` : "") +
              `**Reden**\n${quote(reden)}\n\n` +
              `*Heb je vragen of wil je de bestelling aanpassen? Maak dan een ticket aan in de server, dan helpen we je verder.*`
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
        const embed = new EmbedBuilder()
          .setColor(GEEL)
          .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
          .setTitle("Nieuwe review")
          .setDescription(`**${"★".repeat(sterren)}${"☆".repeat(5 - sterren)}**  ${sterren}/5\n\n${quote(tekst)}`)
          .setTimestamp();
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
