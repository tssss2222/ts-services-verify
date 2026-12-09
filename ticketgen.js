// ticketgen.js — ticketsysteem-generator in het staff-paneel (customIds "tk:")
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder,
} from 'discord.js';
import { cfg, laadCfg, saveCfg } from './ticketcfg.js';
import { SHOP, panelPayload, alleBetalingen, alleCats, naarEmoji } from './orders.js';

const COLOR = 0x00BFFF;
const MAX_EIGEN = 10;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const slug = (t) =>
  String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const geldigEmoji = (e) => /^(<a?:\w+:\d+>|\p{Extended_Pictographic}[\p{Extended_Pictographic}\uFE0F\u200D]*)$/u.test(e);
const bol = (uitLijst, key) => (uitLijst.includes(key) ? '🔴' : '🟢');

const knop = (id, label, emoji, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(`tk:${id}`).setLabel(label).setEmoji(emoji).setStyle(style);
const terugKnop = () => knop('home', 'Terug', '⬅️');

const input = (id, label, { lang = false, req = false, ph, val, max } = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45))
    .setStyle(lang ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(req);
  if (ph) t.setPlaceholder(String(ph).slice(0, 100));
  if (max) t.setMaxLength(max);
  if (val) t.setValue(String(val).slice(0, max || 4000));
  return new ActionRowBuilder().addComponents(t);
};
const modal = (id, titel, ...rijen) => new ModalBuilder().setCustomId(`tk:${id}`).setTitle(titel).addComponents(...rijen);

// ---------- Views ----------
export function ticketView(guild, melding) {
  const pm = cfg.panelMsg;
  const betaal = alleBetalingen().map((p) => `${bol(cfg.paymentsOff, p.key)} ${p.tekst} ${p.naam}`).join('\n');
  const cats = alleCats().map((c) => `${bol(cfg.catsOff, c.key)} ${c.emoji} ${c.naam}`).join('\n');
  const winkel = SHOP.map((c) => `${bol(cfg.shopOff, c.naam)} ${c.emoji} ${c.naam}`).join('\n');
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('🎫 Ticketsysteem')
    .setDescription(
      (melding ? `${melding}\n\n` : '') +
      'Beheer hier het ticketpaneel. 🟢 = aan, 🔴 = uit.\nWijzigingen gelden direct en het geplaatste paneel wordt automatisch ververst.'
    )
    .addFields(
      { name: '💳 Betaalmethodes', value: cut(betaal, 1024), inline: true },
      { name: '📋 Paneel-menu', value: cut(cats, 1024), inline: true },
      { name: '🛒 Winkelcategorieën', value: cut(winkel, 1024), inline: true },
      {
        name: '✏️ Paneeltekst',
        value: cfg.panel.title || cfg.panel.intro || cfg.panel.outro ? 'Aangepast' : 'Standaard',
        inline: true,
      },
      {
        name: '📤 Paneel',
        value: pm ? `[Naar het paneel](https://discord.com/channels/${guild.id}/${pm.channelId}/${pm.messageId})` : '*Nog niet geplaatst*',
        inline: true,
      },
    );
  const r1 = new ActionRowBuilder().addComponents(
    knop('pay', 'Betaalmethodes', '💳', ButtonStyle.Primary),
    knop('cat', 'Paneel-menu', '📋', ButtonStyle.Primary),
    knop('shop', 'Winkel', '🛒', ButtonStyle.Primary),
    knop('text', 'Paneeltekst', '✏️', ButtonStyle.Primary),
  );
  const r2 = new ActionRowBuilder().addComponents(
    knop('publish', 'Paneel plaatsen', '📤', ButtonStyle.Success),
    knop('refresh', 'Paneel verversen', '🔄').setDisabled(!pm),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [r1, r2] };
}

function payView() {
  const lijst = alleBetalingen();
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('💳 Betaalmethodes')
    .setDescription(
      'Kies in het menu welke betaalmethodes klanten mogen gebruiken. Wat geselecteerd is, staat **aan** (minimaal 1).\n\n' +
      lijst.map((p) => `${bol(cfg.paymentsOff, p.key)} ${p.tekst} **${p.naam}**${cfg.customPayments.some((x) => x.key === p.key) ? ' • eigen' : ''}`).join('\n')
    );
  const menu = new StringSelectMenuBuilder().setCustomId('tk:pay_sel').setPlaceholder('Kies de actieve betaalmethodes')
    .setMinValues(1).setMaxValues(lijst.length)
    .addOptions(lijst.map((p) => ({ label: p.naam, value: p.key, emoji: p.emoji, default: !cfg.paymentsOff.includes(p.key) })));
  const rij = new ActionRowBuilder().addComponents(
    knop('pay_add', 'Eigen toevoegen', '➕', ButtonStyle.Success).setDisabled(cfg.customPayments.length >= MAX_EIGEN),
    knop('pay_del', 'Eigen verwijderen', '🗑️', ButtonStyle.Danger).setDisabled(!cfg.customPayments.length),
    terugKnop(),
  );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), rij] };
}

function catView() {
  const lijst = alleCats();
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('📋 Paneel-menu')
    .setDescription(
      'Dit zijn de keuzes in het dropdown-menu van het ticketpaneel. Wat geselecteerd is, staat **aan** (minimaal 1).\n\n' +
      lijst.map((c, n) =>
        `**${n + 1}.** ${bol(cfg.catsOff, c.key)} ${c.emoji} **${c.naam}**${c.key === 'bestellen' ? ' (opent de winkel)' : ''}${cfg.customCats.some((x) => x.key === c.key) ? ' • eigen' : ''}\n└ ${c.kort}`
      ).join('\n')
    );
  const menu = new StringSelectMenuBuilder().setCustomId('tk:cat_sel').setPlaceholder('Kies de actieve categorieën')
    .setMinValues(1).setMaxValues(lijst.length)
    .addOptions(lijst.map((c) => ({
      label: c.naam, value: c.key, description: c.kort.slice(0, 100), emoji: naarEmoji(c.emoji), default: !cfg.catsOff.includes(c.key),
    })));
  const rij = new ActionRowBuilder().addComponents(
    knop('cat_edit', 'Bewerken', '✏️', ButtonStyle.Primary),
    knop('cat_add', 'Toevoegen', '➕', ButtonStyle.Success).setDisabled(cfg.customCats.length >= MAX_EIGEN),
    knop('cat_del', 'Eigen verwijderen', '🗑️', ButtonStyle.Danger).setDisabled(!cfg.customCats.length),
    terugKnop(),
  );
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), rij] };
}

function shopView() {
  const embed = new EmbedBuilder().setColor(COLOR).setTitle('🛒 Winkelcategorieën')
    .setDescription(
      'Kies welke categorieën klanten in de winkel zien (onder **Bestellen**). Minimaal 1.\n\n' +
      SHOP.map((c) => `${bol(cfg.shopOff, c.naam)} ${c.emoji} **${c.naam}** — ${c.kort}`).join('\n')
    );
  const menu = new StringSelectMenuBuilder().setCustomId('tk:shop_sel').setPlaceholder('Kies de zichtbare categorieën')
    .setMinValues(1).setMaxValues(SHOP.length)
    .addOptions(SHOP.map((c, idx) => ({
      label: c.naam, value: String(idx), description: c.kort.slice(0, 100), emoji: c.emoji, default: !cfg.shopOff.includes(c.naam),
    })));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), new ActionRowBuilder().addComponents(terugKnop())] };
}

// ---------- Paneel plaatsen / verversen ----------
async function plaats(guild, huidigKanaal, kanaalId) {
  const ch = kanaalId ? await guild.channels.fetch(kanaalId).catch(() => null) : huidigKanaal;
  if (!ch?.isTextBased()) return '❌ Dat is geen geldig tekstkanaal.';
  const msg = await ch.send(panelPayload()).catch((e) => e);
  if (msg instanceof Error) return `❌ Plaatsen mislukt: ${msg.message}`;
  cfg.panelMsg = { channelId: ch.id, messageId: msg.id };
  await saveCfg();
  return `✅ Paneel geplaatst in ${ch}.`;
}

async function ververs(guild) {
  const pm = cfg.panelMsg;
  if (!pm) return '❌ Er is nog geen paneel geplaatst.';
  const ch = await guild.channels.fetch(pm.channelId).catch(() => null);
  const msg = await ch?.messages.fetch(pm.messageId).catch(() => null);
  if (!msg) return '❌ Het oude paneel is niet gevonden. Plaats een nieuw paneel.';
  const p = panelPayload();
  await msg.edit({ embeds: p.embeds, components: p.components, files: p.files }).catch(() => {});
  return '✅ Paneel ververst.';
}

// ---------- Registratie ----------
export function setupTicketGen(client, { isStaff, log }) {
  const opslaan = async (guild, tekst) => {
    await saveCfg();
    if (tekst) log(guild, tekst).catch(() => {});
    await ververs(guild).catch(() => null); // geplaatst paneel stil bijwerken
  };

  client.on('interactionCreate', async (i) => {
    if (!i.customId || !i.customId.startsWith('tk:')) return;
    if (!i.guild || !isStaff(i.member)) return i.reply({ content: '❌ Alleen staff.', ephemeral: true });
    await laadCfg();
    const key = i.customId.split(':')[1];
    const fout = (t) => i.reply({ content: `❌ ${t}`, ephemeral: true });
    const wie = `<@${i.user.id}>`;

    try {
      // ===== Selectmenu's =====
      if (i.isStringSelectMenu()) {
        if (key === 'pay_sel') {
          cfg.paymentsOff = alleBetalingen().map((p) => p.key).filter((k) => !i.values.includes(k));
          await opslaan(i.guild, `💳 ${wie} paste de betaalmethodes aan`);
          return i.update(payView());
        }
        if (key === 'cat_sel') {
          cfg.catsOff = alleCats().map((c) => c.key).filter((k) => !i.values.includes(k));
          await opslaan(i.guild, `📋 ${wie} paste het paneel-menu aan`);
          return i.update(catView());
        }
        if (key === 'shop_sel') {
          cfg.shopOff = SHOP.filter((_, idx) => !i.values.includes(String(idx))).map((c) => c.naam);
          await opslaan(i.guild, `🛒 ${wie} paste de winkelcategorieën aan`);
          return i.update(shopView());
        }
      }

      // ===== Knoppen =====
      if (i.isButton()) {
        if (key === 'home') return i.update(ticketView(i.guild));
        if (key === 'pay') return i.update(payView());
        if (key === 'cat') return i.update(catView());
        if (key === 'shop') return i.update(shopView());
        if (key === 'refresh') {
          await i.deferUpdate();
          return i.editReply(ticketView(i.guild, await ververs(i.guild)));
        }
        if (key === 'publish') {
          return i.showModal(modal('m_publish', 'Paneel plaatsen',
            input('channel', 'Kanaal-ID (leeg = dit kanaal)', { ph: '1234567890' })));
        }
        if (key === 'text') {
          return i.showModal(modal('m_text', 'Paneeltekst',
            input('title', 'Titel (leeg = standaard)', { val: cfg.panel.title, max: 200 }),
            input('intro', 'Introductie (leeg = standaard)', { lang: true, val: cfg.panel.intro, max: 1000 }),
            input('outro', 'Slotzin (leeg = standaard)', { lang: true, val: cfg.panel.outro, max: 500 })));
        }
        if (key === 'pay_add') {
          return i.showModal(modal('m_pay_add', 'Betaalmethode toevoegen',
            input('naam', 'Naam', { req: true, max: 30, ph: 'Bijvoorbeeld: iDEAL' }),
            input('emoji', 'Emoji (optioneel)', { max: 60, ph: '💰  of  <:naam:123456>' })));
        }
        if (key === 'pay_del') {
          return i.showModal(modal('m_pay_del', 'Betaalmethode verwijderen',
            input('naam', 'Naam van de eigen methode', { req: true, max: 30, ph: cfg.customPayments.map((p) => p.naam).join(', ') })));
        }
        if (key === 'cat_edit') {
          return i.showModal(modal('m_cat_edit', 'Categorie bewerken',
            input('nr', 'Nummer uit de lijst', { req: true, max: 2 }),
            input('naam', 'Nieuwe naam (leeg = laten)', { max: 45 }),
            input('kort', 'Korte tekst in menu (leeg = laten)', { max: 100 }),
            input('uitleg', 'Uitleg in paneel (leeg = laten)', { max: 200 }),
            input('emoji', 'Nieuwe emoji (leeg = laten)', { max: 60 })));
        }
        if (key === 'cat_add') {
          return i.showModal(modal('m_cat_add', 'Categorie toevoegen',
            input('naam', 'Naam', { req: true, max: 45, ph: 'Bijvoorbeeld: Support' }),
            input('kort', 'Korte tekst in menu', { req: true, max: 100 }),
            input('uitleg', 'Uitleg in paneel', { req: true, max: 200 }),
            input('emoji', 'Emoji', { max: 60, ph: '🛠️ (leeg = 💬)' }),
            input('vraag', 'Extra vraag in formulier (optioneel)', { max: 45, ph: 'Bijvoorbeeld: Bestelnummer' })));
        }
        if (key === 'cat_del') {
          return i.showModal(modal('m_cat_del', 'Categorie verwijderen',
            input('nr', 'Nummer uit de lijst (alleen eigen)', { req: true, max: 2 })));
        }
      }

      // ===== Modals =====
      if (i.isModalSubmit()) {
        const f = (id) => (i.fields.getTextInputValue(id) || '').trim();

        if (key === 'm_publish') {
          const id = f('channel').replace(/[<#>]/g, '');
          return i.update(ticketView(i.guild, await plaats(i.guild, i.channel, id)));
        }

        if (key === 'm_text') {
          cfg.panel = { title: f('title'), intro: f('intro'), outro: f('outro') };
          await opslaan(i.guild, `✏️ ${wie} paste de paneeltekst aan`);
          return i.update(ticketView(i.guild, '✅ Paneeltekst opgeslagen.'));
        }

        if (key === 'm_pay_add') {
          const naam = f('naam'); const emoji = f('emoji');
          const k = 'x-' + slug(naam);
          if (!slug(naam)) return fout('Geef een geldige naam op.');
          if (emoji && !geldigEmoji(emoji)) return fout('Dat is geen geldige emoji.');
          if (alleBetalingen().some((p) => p.key === k || p.naam.toLowerCase() === naam.toLowerCase())) return fout('Die betaalmethode bestaat al.');
          cfg.customPayments.push({ key: k, naam, emoji });
          await opslaan(i.guild, `💳 ${wie} voegde betaalmethode **${naam}** toe`);
          return i.update(payView());
        }
        if (key === 'm_pay_del') {
          const naam = f('naam').toLowerCase();
          const p = cfg.customPayments.find((x) => x.naam.toLowerCase() === naam);
          if (!p) return fout('Geen eigen betaalmethode met die naam. Standaardmethodes kun je alleen uitzetten.');
          cfg.customPayments = cfg.customPayments.filter((x) => x.key !== p.key);
          cfg.paymentsOff = cfg.paymentsOff.filter((k) => k !== p.key);
          if (!alleBetalingen().some((x) => !cfg.paymentsOff.includes(x.key))) cfg.paymentsOff = [];
          await opslaan(i.guild, `💳 ${wie} verwijderde betaalmethode **${p.naam}**`);
          return i.update(payView());
        }

        if (key === 'm_cat_edit') {
          const c = alleCats()[parseInt(f('nr'), 10) - 1];
          if (!c) return fout('Dat nummer bestaat niet.');
          const wijz = {};
          if (f('naam')) wijz.naam = f('naam');
          if (f('kort')) wijz.kort = f('kort');
          if (f('uitleg')) wijz.uitleg = f('uitleg');
          if (f('emoji')) {
            if (!geldigEmoji(f('emoji'))) return fout('Dat is geen geldige emoji.');
            wijz.emoji = f('emoji');
          }
          const eigen = cfg.customCats.find((x) => x.key === c.key);
          if (eigen) Object.assign(eigen, wijz);
          else cfg.catOverride[c.key] = { ...(cfg.catOverride[c.key] || {}), ...wijz };
          await opslaan(i.guild, `📋 ${wie} paste categorie **${c.naam}** aan`);
          return i.update(catView());
        }
        if (key === 'm_cat_add') {
          const naam = f('naam'); const k = slug(naam);
          const emoji = f('emoji') || '💬';
          if (!k) return fout('Geef een geldige naam op.');
          if (!geldigEmoji(emoji)) return fout('Dat is geen geldige emoji.');
          if (alleCats().some((c) => c.key === k)) return fout('Er bestaat al een categorie met die naam.');
          cfg.customCats.push({
            key: k, naam, kort: f('kort'), uitleg: f('uitleg'), emoji,
            extraLabel: f('vraag') || 'Onderwerp (optioneel)', extraHint: 'Waar gaat het ongeveer over?',
            extraVerplicht: Boolean(f('vraag')),
          });
          await opslaan(i.guild, `📋 ${wie} voegde categorie **${naam}** toe`);
          return i.update(catView());
        }
        if (key === 'm_cat_del') {
          const c = alleCats()[parseInt(f('nr'), 10) - 1];
          if (!c) return fout('Dat nummer bestaat niet.');
          if (!cfg.customCats.some((x) => x.key === c.key)) return fout('Standaardcategorieën kun je alleen uitzetten, niet verwijderen.');
          cfg.customCats = cfg.customCats.filter((x) => x.key !== c.key);
          cfg.catsOff = cfg.catsOff.filter((k) => k !== c.key);
          if (!alleCats().some((x) => !cfg.catsOff.includes(x.key))) cfg.catsOff = [];
          await opslaan(i.guild, `📋 ${wie} verwijderde categorie **${c.naam}**`);
          return i.update(catView());
        }
      }
    } catch (e) {
      console.error('[ticketgen]', e);
      if (!i.replied && !i.deferred) i.reply({ content: '❌ Er ging iets mis.', ephemeral: true }).catch(() => {});
    }
  });
}
