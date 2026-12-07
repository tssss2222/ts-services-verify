// embedgen.js — Embed generator voor het staff-paneel van TS SERVICES (discord.js v14)
// Wordt gebruikt door staff.js:  import { embedView, setupEmbedGen } from './embedgen.js';
//
// Werking: je stelt een embed samen met knoppen, ziet direct een preview, kiest een kanaal en verstuurt.
// Alles werkt met customIds die beginnen met "eg:" (staff.js gebruikt "st:").

import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
  EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits,
} from 'discord.js';

const COLOR = 0x00BFFF;
const MAX_FIELDS = 25;
const MAX_BUTTONS = 5;

// ---------- Concepten (per staff-lid, in het geheugen) ----------
const drafts = new Map();
const newDraft = (channelId) => ({
  title: '', description: '', url: '', color: COLOR, image: '', thumbnail: '',
  author: '', footer: '', timestamp: false, fields: [], buttons: [], channelId,
});
const getDraft = (userId, channelId) => {
  let d = drafts.get(userId);
  if (!d) { d = newDraft(channelId); drafts.set(userId, d); }
  return d;
};

// ---------- Helpers ----------
const isUrl = (s) => /^https?:\/\/\S+\.\S+/i.test(s);
const hasContent = (d) => !!(d.title || d.description || d.author || d.image || d.thumbnail || d.footer || d.fields.length);

const input = (id, label, { style = TextInputStyle.Short, required = false, placeholder, value, max } = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required);
  if (placeholder) t.setPlaceholder(String(placeholder).slice(0, 100));
  if (value) t.setValue(String(value).slice(0, max || 1000));
  if (max) t.setMaxLength(max);
  return new ActionRowBuilder().addComponents(t);
};

function buildEmbed(d) {
  const e = new EmbedBuilder().setColor(d.color);
  if (d.title) e.setTitle(d.title);
  if (d.url && d.title) e.setURL(d.url);
  if (d.description) e.setDescription(d.description);
  if (d.author) e.setAuthor({ name: d.author });
  if (d.image) e.setImage(d.image);
  if (d.thumbnail) e.setThumbnail(d.thumbnail);
  if (d.footer) e.setFooter({ text: d.footer });
  if (d.timestamp) e.setTimestamp();
  if (d.fields.length) e.addFields(d.fields);
  return e;
}

// ---------- View (past in het staff-menu) ----------
export function embedView(userId, channelId) {
  const d = getDraft(userId, channelId);

  const info = new EmbedBuilder().setColor(COLOR)
    .setTitle('🧩 Embed generator')
    .setDescription(
      'Stel hieronder je embed samen. De **preview** staat onder dit blok.\n\n' +
      `📣 **Kanaal:** <#${d.channelId}>\n` +
      `🧱 **Velden:** ${d.fields.length}/${MAX_FIELDS}  •  🔗 **Knoppen:** ${d.buttons.length}/${MAX_BUTTONS}  •  🕒 **Tijd:** ${d.timestamp ? 'aan' : 'uit'}`
    );

  const preview = hasContent(d)
    ? buildEmbed(d)
    : new EmbedBuilder().setColor(d.color).setDescription('*Je embed is nog leeg. Klik op **Tekst** of **Uiterlijk** om te beginnen.*');

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('eg:text').setLabel('Tekst').setEmoji('✏️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('eg:look').setLabel('Uiterlijk').setEmoji('🎨').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('eg:field_add').setLabel('Veld').setEmoji('➕').setStyle(ButtonStyle.Secondary).setDisabled(d.fields.length >= MAX_FIELDS),
    new ButtonBuilder().setCustomId('eg:field_del').setLabel('Veld').setEmoji('➖').setStyle(ButtonStyle.Secondary).setDisabled(!d.fields.length),
    new ButtonBuilder().setCustomId('eg:time').setLabel('Tijd').setEmoji('🕒').setStyle(d.timestamp ? ButtonStyle.Success : ButtonStyle.Secondary),
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder().setCustomId('eg:channel')
      .setPlaceholder('📣 Kies een kanaal (standaard: het kanaal waar je dit opende)')
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
  );
  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('eg:send').setLabel('Versturen').setEmoji('📨').setStyle(ButtonStyle.Success).setDisabled(!hasContent(d)),
    new ButtonBuilder().setCustomId('eg:link').setLabel('Link-knop').setEmoji('🔗').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('eg:reset').setLabel('Reset').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('st:home').setLabel('Terug').setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [info, preview], components: [row1, row2, row3] };
}

// ---------- Registratie ----------
// deps: { isStaff(member), log(guild, text) }
export function setupEmbedGen(client, { isStaff, log } = {}) {
  client.on('interactionCreate', async (i) => {
    if (!i.customId?.startsWith('eg:')) return;
    if (!i.guild || !isStaff?.(i.member)) return i.reply({ content: '❌ Alleen staff.', ephemeral: true });

    const key = i.customId.slice(3);
    const d = getDraft(i.user.id, i.channelId);
    const bad = (t) => i.reply({ content: `❌ ${t}`, ephemeral: true });
    const refresh = () => i.update(embedView(i.user.id, i.channelId));

    try {
      // Kanaalkeuze
      if (i.isChannelSelectMenu() && key === 'channel') {
        d.channelId = i.values[0];
        return refresh();
      }

      // Knoppen
      if (i.isButton()) {
        if (key === 'text') {
          return i.showModal(new ModalBuilder().setCustomId('eg:m_text').setTitle('Titel en tekst').addComponents(
            input('title', 'Titel', { placeholder: 'Bijv. Nieuwe prijzen!', value: d.title, max: 256 }),
            input('description', 'Beschrijving', { style: TextInputStyle.Paragraph, placeholder: 'Ondersteunt **vet**, *schuin*, # koppen en emoji', value: d.description, max: 4000 }),
            input('url', 'Link op de titel (optioneel)', { placeholder: 'https://...', value: d.url, max: 500 }),
          ));
        }
        if (key === 'look') {
          return i.showModal(new ModalBuilder().setCustomId('eg:m_look').setTitle('Uiterlijk').addComponents(
            input('color', 'Kleur (hex, leeg = standaard)', { placeholder: '#00BFFF', value: '#' + d.color.toString(16).padStart(6, '0').toUpperCase(), max: 7 }),
            input('image', 'Grote afbeelding (URL)', { placeholder: 'https://...png / .gif', value: d.image, max: 500 }),
            input('thumbnail', 'Kleine afbeelding rechtsboven (URL)', { placeholder: 'https://...', value: d.thumbnail, max: 500 }),
            input('author', 'Bovenregel (author)', { placeholder: 'TS SERVICES', value: d.author, max: 256 }),
            input('footer', 'Footer (optioneel)', { value: d.footer, max: 2048 }),
          ));
        }
        if (key === 'field_add') {
          return i.showModal(new ModalBuilder().setCustomId('eg:m_field').setTitle('Veld toevoegen').addComponents(
            input('name', 'Titel van het veld', { required: true, max: 256 }),
            input('value', 'Tekst van het veld', { style: TextInputStyle.Paragraph, required: true, max: 1024 }),
            input('inline', 'Naast elkaar tonen? (ja / nee)', { placeholder: 'nee', max: 3 }),
          ));
        }
        if (key === 'field_del') { d.fields.pop(); return refresh(); }
        if (key === 'time') { d.timestamp = !d.timestamp; return refresh(); }
        if (key === 'reset') { drafts.set(i.user.id, newDraft(d.channelId)); return refresh(); }
        if (key === 'link') {
          return i.showModal(new ModalBuilder().setCustomId('eg:m_link').setTitle('Link-knop').addComponents(
            input('label', 'Tekst op de knop (beide leeg = laatste weg)', { placeholder: 'Bijv. Open ticket', max: 80 }),
            input('url', 'Link', { placeholder: 'https://discord.com/channels/...', max: 500 }),
          ));
        }
        if (key === 'send') {
          if (!hasContent(d)) return bad('Je embed is nog leeg.');
          const ch = i.guild.channels.cache.get(d.channelId);
          if (!ch || !ch.isTextBased()) return bad('Dat kanaal bestaat niet meer. Kies een ander kanaal.');
          const me = i.guild.members.me;
          if (!ch.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]))
            return bad(`Ik mag niet versturen in <#${ch.id}> (kanaal bekijken, berichten sturen en links insluiten nodig).`);
          const payload = { embeds: [buildEmbed(d)] };
          if (d.buttons.length) {
            payload.components = [new ActionRowBuilder().addComponents(
              d.buttons.map(b => new ButtonBuilder().setLabel(b.label).setURL(b.url).setStyle(ButtonStyle.Link)),
            )];
          }
          const msg = await ch.send(payload).catch((e) => ({ error: e }));
          if (msg.error) return bad(`Versturen mislukt: ${msg.error.message}`);
          await log?.(i.guild, `🧩 <@${i.user.id}> stuurde een embed in <#${ch.id}>`);
          return i.reply({ content: `✅ Embed verstuurd in <#${ch.id}>: ${msg.url}`, ephemeral: true });
        }
      }

      // Modals
      if (i.isModalSubmit()) {
        if (key === 'm_text') {
          const url = i.fields.getTextInputValue('url').trim();
          if (url && !isUrl(url)) return bad('Dat is geen geldige link (begin met https://).');
          d.title = i.fields.getTextInputValue('title').trim();
          d.description = i.fields.getTextInputValue('description').trim();
          d.url = url;
          return refresh();
        }
        if (key === 'm_look') {
          const colorRaw = i.fields.getTextInputValue('color').trim().replace('#', '');
          const image = i.fields.getTextInputValue('image').trim();
          const thumb = i.fields.getTextInputValue('thumbnail').trim();
          if (colorRaw && !/^[0-9a-f]{6}$/i.test(colorRaw)) return bad('Ongeldige kleur. Gebruik een hexcode zoals #00BFFF.');
          if (image && !isUrl(image)) return bad('De grote afbeelding moet een geldige link zijn (https://...).');
          if (thumb && !isUrl(thumb)) return bad('De kleine afbeelding moet een geldige link zijn (https://...).');
          d.color = colorRaw ? parseInt(colorRaw, 16) : COLOR;
          d.image = image;
          d.thumbnail = thumb;
          d.author = i.fields.getTextInputValue('author').trim();
          d.footer = i.fields.getTextInputValue('footer').trim();
          return refresh();
        }
        if (key === 'm_field') {
          if (d.fields.length >= MAX_FIELDS) return bad(`Maximaal ${MAX_FIELDS} velden.`);
          const inline = ['ja', 'j', 'yes', 'y', 'true', '1'].includes(i.fields.getTextInputValue('inline').trim().toLowerCase());
          d.fields.push({
            name: i.fields.getTextInputValue('name').trim(),
            value: i.fields.getTextInputValue('value').trim(),
            inline,
          });
          return refresh();
        }
        if (key === 'm_link') {
          const label = i.fields.getTextInputValue('label').trim();
          const url = i.fields.getTextInputValue('url').trim();
          if (!label && !url) { d.buttons.pop(); return refresh(); }
          if (!label || !url) return bad('Vul zowel de tekst als de link in.');
          if (!isUrl(url)) return bad('Dat is geen geldige link (begin met https://).');
          if (d.buttons.length >= MAX_BUTTONS) return bad(`Maximaal ${MAX_BUTTONS} knoppen.`);
          d.buttons.push({ label, url });
          return refresh();
        }
      }
    } catch (e) {
      console.error('[embedgen]', e);
      if (!i.replied && !i.deferred) i.reply({ content: '❌ Er ging iets mis.', ephemeral: true }).catch(() => {});
    }
  });
}
