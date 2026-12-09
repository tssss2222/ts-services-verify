// ticketcfg.js — opgeslagen instellingen van het ticketsysteem
import fs from 'fs';

const UP_URL = process.env.UPSTASH_URL;
const UP_TOKEN = process.env.UPSTASH_TOKEN;
const KEY = 'ts:ticketcfg';
const FILE = './ticket-config.json';

const standaard = () => ({
  paymentsOff: ['gift', 'giftcard'], // standaard uit: Discord Gift en Giftcard
  customPayments: [],                // [{ key, naam, emoji }]
  catsOff: [],                       // uitgezette paneel-categorieën (keys)
  catOverride: {},                   // aangepaste teksten van standaard-categorieën
  customCats: [],                    // eigen paneel-categorieën
  shopOff: [],                       // uitgezette winkelcategorieën (namen)
  panel: { title: '', intro: '', outro: '' }, // leeg = standaardtekst
  panelMsg: null,                    // { channelId, messageId } van het geplaatste paneel
});

export const cfg = standaard();
let geladen = null;

export function laadCfg() {
  geladen ||= (async () => {
    try {
      let raw = null;
      if (UP_URL && UP_TOKEN) {
        const r = await fetch(UP_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${UP_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(['GET', KEY]),
        });
        raw = (await r.json()).result;
      } else if (fs.existsSync(FILE)) {
        raw = fs.readFileSync(FILE, 'utf8');
      }
      if (raw) Object.assign(cfg, standaard(), JSON.parse(raw));
    } catch (e) {
      console.error('[ticketcfg] laden mislukt:', e.message);
    }
  })();
  return geladen;
}

export async function saveCfg() {
  try {
    if (UP_URL && UP_TOKEN) {
      await fetch(UP_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${UP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(['SET', KEY, JSON.stringify(cfg)]),
      });
    } else {
      fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2));
    }
  } catch (e) {
    console.error('[ticketcfg] opslaan mislukt:', e.message);
  }
}
