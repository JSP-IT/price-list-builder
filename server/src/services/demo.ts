// Example data for JSP-IT Business Suite (POST, DELETE and GET /api/suite/demo): the price lists and templates a small
// Finnish cleaning and property services company ("Esimerkki Oy", "Example Ltd") would have, made by a few example
// people and by the administrator who asked for them, with changes earlier today so that the dashboard's feed has
// something to show.
//
// Every record the demo adds is marked (records.demo, users.demo), so that it can be removed again without touching
// real data. The shared settings and the company details are filled in only while they are still default or empty;
// their earlier data is kept in records.demo_original and put back on removal, unless someone has changed them since.
// Demo people have no single sign-on subject, an address under the reserved .invalid domain, and are deactivated:
// nobody can sign in as them or be linked to them.
import type { Db } from '../db/database.ts';
import { transaction } from '../db/database.ts';
import { HttpError } from '../http.ts';
import type { Role } from '../auth/sessions.ts';
import {
  DEFAULT_TEMPLATE_ID,
  LIMITS,
  defaultSettings,
  newCategory,
  newId,
  newRow,
  parseMoney,
  samplePriceLists,
  validatePriceList,
  validateTemplate,
  type Company,
  type Language,
  type PriceList,
  type Settings,
  type SharedSettings,
  type Template,
} from '../shared.ts';
import { addDays, dateInZone, instantInZone, startOfDayInZone } from './dates.ts';
import { SINGLE_ID } from './records.ts';

export interface DemoStatus {
  present: boolean;
  /** The number of demo records stored: price lists, templates, people and filled-in settings or company details. */
  items: number;
}

/** Who did something in the demo data: the administrator who asked for it, or one of the example people. */
type Who = 'me' | 'maija' | 'juha' | 'anna';

const PEOPLE: { key: Exclude<Who, 'me'>; name: string; email: string; role: Role }[] = [
  { key: 'maija', name: 'Maija Virtanen', email: 'maija.virtanen@demo.invalid', role: 'editor' },
  { key: 'juha', name: 'Juha Nieminen', email: 'juha.nieminen@demo.invalid', role: 'editor' },
  { key: 'anna', name: 'Anna Korhonen', email: 'anna.korhonen@demo.invalid', role: 'admin' },
];

const COMPANY: Record<Language, Omit<Company, 'logo'>> = {
  fi: {
    name: 'Esimerkki Oy',
    businessId: '1234567-8',
    address: 'Esimerkkikatu 12 B\n00100 Helsinki',
    phone: '+358 40 123 4567',
    email: 'myynti@example.com',
    website: 'www.example.com',
  },
  en: {
    name: 'Example Ltd',
    businessId: '1234567-8',
    address: '12 Example Street\n00100 Helsinki, Finland',
    phone: '+358 40 123 4567',
    email: 'sales@example.com',
    website: 'www.example.com',
  },
};

type TemplateKey = 'house' | 'business' | 'campaign';

const TEMPLATES: { key: TemplateKey; name: Record<Language, string>; values: Omit<Template, 'id' | 'name' | 'builtIn'> }[] = [
  {
    key: 'house',
    name: { fi: 'Esimerkki Oy – talon tyyli', en: 'Example Ltd – house style' },
    values: {
      style: 'modern',
      font: 'helvetica',
      fontSize: 10,
      accentColor: '#0f5c4a',
      textColor: '#1f2328',
      pageSize: 'A4',
      logoPosition: 'left',
      logoHeight: 44,
      showDescriptions: true,
      showUnits: true,
      showVatColumn: false,
      stripedRows: true,
      showPageNumbers: true,
    },
  },
  {
    key: 'business',
    name: { fi: 'Yritysasiakkaat', en: 'Business customers' },
    values: {
      style: 'compact',
      font: 'helvetica',
      fontSize: 9,
      accentColor: '#334155',
      textColor: '#1f2328',
      pageSize: 'A4',
      logoPosition: 'right',
      logoHeight: 36,
      showDescriptions: true,
      showUnits: true,
      showVatColumn: true,
      stripedRows: true,
      showPageNumbers: true,
    },
  },
  {
    key: 'campaign',
    name: { fi: 'Kampanjat', en: 'Campaigns' },
    values: {
      style: 'classic',
      font: 'helvetica',
      fontSize: 11,
      accentColor: '#b4232a',
      textColor: '#1f2328',
      pageSize: 'A4',
      logoPosition: 'right',
      logoHeight: 48,
      showDescriptions: true,
      showUnits: true,
      showVatColumn: false,
      stripedRows: false,
      showPageNumbers: false,
    },
  },
];

const UNITS = {
  h: ['h', 'h'],
  visit: ['kerta', 'visit'],
  m2: ['m²', 'm²'],
  pc: ['kpl', 'pc'],
  month: ['kk', 'month'],
  window: ['ikkuna', 'window'],
  pane: ['lasi', 'pane'],
  seat: ['istuin', 'seat'],
  load: ['kuorma', 'load'],
  stairMonth: ['porras/kk', 'stairwell/month'],
  matMonth: ['matto/kk', 'mat/month'],
} as const satisfies Record<string, readonly [string, string]>;

/** A row: name, unit, price (cents written as "52,00"), description, starting price. Texts are Finnish and English. */
type DemoRow = [name: [string, string], unit: keyof typeof UNITS, price: string, description?: [string, string], from?: boolean];
type DemoCategory = [name: [string, string], description: [string, string], rows: DemoRow[]];

/** When and by whom: `day` days before today (0 is today) at a wall-clock time in the requested time zone. */
interface Stamp {
  day: number;
  time: string;
  by: Who;
}

interface DemoList {
  name: [string, string];
  title: [string, string];
  intro: [string, string];
  notes: [string, string];
  template: TemplateKey | string;
  priceEntry: PriceList['priceEntry'];
  priceDisplay: PriceList['priceDisplay'];
  /** Validity relative to today, in days, or a fixed year offset; empty for none. */
  validity: (today: string, year: number) => [string, string];
  categories: DemoCategory[];
}

/** The history of a price list: created, last changed (if ever) and how many versions it has had. */
interface Plan {
  created: Stamp;
  changed?: Stamp;
  version: number;
}

const OWN_LISTS: (DemoList & Plan)[] = [
  {
    name: ['Toimistosiivous yrityksille', 'Office cleaning for businesses'],
    title: ['Toimistosiivous', 'Office cleaning'],
    intro: [
      'Säännöllinen toimistosiivous kiinteään kuukausihintaan. Hinnat koskevat Helsinkiä, Espoota ja Vantaata.',
      'Regular office cleaning at a fixed monthly price in Helsinki, Espoo and Vantaa.',
    ],
    notes: ['Sopimuksen irtisanomisaika on yksi kuukausi. Maksuehto 14 päivää netto.', 'One month notice period. Payment terms 14 days net.'],
    template: 'business',
    priceEntry: 'net',
    priceDisplay: 'net',
    validity: (today) => [addDays(today, -200), ''],
    categories: [
      [['Säännöllinen siivous', 'Regular cleaning'], ['Siivous kerran viikossa sovittuna päivänä.', 'Cleaning once a week on an agreed day.'], [
        [['Toimistosiivous, alle 200 m²', 'Office cleaning, under 200 m²'], 'month', '390,00', undefined, true],
        [['Toimistosiivous, 200–500 m²', 'Office cleaning, 200–500 m²'], 'month', '690,00', undefined, true],
        [['Lisäsiivouskerta', 'Extra cleaning visit'], 'h', '48,00'],
      ]],
      [['Lisäpalvelut', 'Extras'], ['', ''], [
        [['Kahvikeittiön perusteellinen siivous', 'Kitchenette deep clean'], 'visit', '95,00'],
        [['Lattioiden vahaus', 'Floor waxing'], 'm2', '4,20', ['Sisältää vanhan vahan poiston.', 'Includes stripping the old wax.']],
        [['Ikkunanpesu toimistossa', 'Office window cleaning'], 'window', '12,00'],
      ]],
    ],
    created: { day: 200, time: '08:50', by: 'anna' },
    changed: { day: 45, time: '14:10', by: 'juha' },
    version: 2,
  },
  {
    name: ['Porrassiivous taloyhtiöille', 'Stairwell cleaning for housing companies'],
    title: ['Porrassiivous ja yhteiset tilat', 'Stairwells and shared spaces'],
    intro: ['Hinnat taloyhtiöille. Teemme kohteesta maksuttoman katselmuksen ennen sopimusta.', 'Prices for housing companies. We visit the building free of charge before the contract.'],
    notes: ['Hinnat sisältävät siivousaineet ja -välineet.', 'Cleaning products and equipment are included.'],
    template: 'business',
    priceEntry: 'net',
    priceDisplay: 'both',
    validity: (today) => [addDays(today, -300), ''],
    categories: [
      [['Porrassiivous', 'Stairwell cleaning'], ['', ''], [
        [['Porrassiivous kerran viikossa', 'Weekly stairwell cleaning'], 'stairMonth', '85,00'],
        [['Porrassiivous kahdesti kuussa', 'Stairwell cleaning twice a month'], 'stairMonth', '55,00'],
        [['Kuramattojen vaihto', 'Dirt mat change'], 'matMonth', '18,00'],
      ]],
      [['Yhteiset tilat', 'Shared spaces'], ['', ''], [
        [['Saunan pesu', 'Sauna cleaning'], 'visit', '65,00'],
        [['Pesutuvan siivous', 'Laundry room cleaning'], 'visit', '45,00'],
        [['Kerhohuoneen siivous', 'Club room cleaning'], 'visit', '40,00'],
      ]],
    ],
    created: { day: 300, time: '12:00', by: 'juha' },
    version: 1,
  },
  {
    name: ['Muuttosiivouspaketit', 'Move-out cleaning packages'],
    title: ['Muuttosiivous kiinteään hintaan', 'Move-out cleaning at a fixed price'],
    intro: ['Kiinteähintaiset muuttosiivoukset. Kotitalousvähennys koskee koko hintaa.', 'Fixed-price move-out cleaning for homes of every size.'],
    notes: ['Varaa viimeistään viikkoa ennen muuttoa.', 'Book at least a week before you move.'],
    template: 'builtin-elegant',
    priceEntry: 'gross',
    priceDisplay: 'gross',
    validity: () => ['', ''],
    categories: [
      [['Paketit', 'Packages'], ['Kaikki pinnat, kaapit sisältä, kodinkoneet ja ikkunat sisäpuolelta.', 'All surfaces, cabinets inside, appliances and windows from inside.'], [
        [['Yksiö, enintään 35 m²', 'Studio, up to 35 m²'], 'visit', '240,00', undefined, true],
        [['Kaksio, enintään 60 m²', 'One-bedroom flat, up to 60 m²'], 'visit', '320,00', undefined, true],
        [['Kolmio, enintään 85 m²', 'Two-bedroom flat, up to 85 m²'], 'visit', '420,00', undefined, true],
        [['Omakotitalo', 'Detached house'], 'm2', '5,50', undefined, true],
      ]],
      [['Lisät', 'Extras'], ['', ''], [
        [['Parvekkeen pesu', 'Balcony cleaning'], 'visit', '49,00'],
        [['Saunan pesu', 'Sauna cleaning'], 'visit', '59,00'],
        [['Kodinkoneiden sisäpesu', 'Appliance cleaning inside'], 'pc', '35,00'],
      ]],
    ],
    created: { day: 60, time: '10:00', by: 'me' },
    changed: { day: 0, time: '09:20', by: 'maija' },
    version: 3,
  },
  {
    name: ['Ikkunanpesukampanja kevät {next}', 'Spring window cleaning campaign {next}'],
    title: ['Kevään ikkunanpesu {next}', 'Spring window cleaning {next}'],
    intro: ['Kirkkaat ikkunat kevääksi kampanjahintaan.', 'Clear windows for spring at campaign prices.'],
    notes: ['Kampanjahinnat koskevat 1.3.–31.5. tehtäviä töitä.', 'Campaign prices apply to work done from 1 March to 31 May.'],
    template: 'campaign',
    priceEntry: 'gross',
    priceDisplay: 'gross',
    validity: (_today, year) => [`${year + 1}-03-01`, `${year + 1}-05-31`],
    categories: [
      [['Kampanjahinnat', 'Campaign prices'], ['', ''], [
        [['Ikkunanpesu, kerrostalo', 'Window cleaning, apartment'], 'window', '15,00', ['Normaalihinta 18,00 €.', 'Normally €18.00.']],
        [['Ikkunanpesu, omakotitalo', 'Window cleaning, house'], 'window', '19,00'],
        [['Parvekelasien pesu', 'Balcony glazing'], 'pane', '8,00'],
        [['Kattoikkunat', 'Roof windows'], 'window', '25,00'],
      ]],
    ],
    created: { day: 0, time: '07:45', by: 'me' },
    version: 1,
  },
  {
    name: ['Piha- ja lumityöt {year}–{next}', 'Garden and snow work {year}–{next}'],
    title: ['Piha- ja lumityöt', 'Garden and snow work'],
    intro: ['Lumityöt talvella ja pihatyöt keväällä ja syksyllä.', 'Snow work in winter, garden work in spring and autumn.'],
    notes: ['Lumityöt aloitetaan, kun lunta on satanut yli 5 cm.', 'Snow clearing starts when more than 5 cm of snow has fallen.'],
    template: 'house',
    priceEntry: 'net',
    priceDisplay: 'both',
    validity: (today) => [addDays(today, -60), addDays(today, 140)],
    categories: [
      [['Lumityöt', 'Snow work'], ['', ''], [
        [['Lumen auraus traktorilla', 'Snow ploughing by tractor'], 'h', '95,00'],
        [['Lumen luonti käsin', 'Snow shovelling by hand'], 'h', '52,00'],
        [['Lumen pudotus katolta', 'Roof snow removal'], 'h', '120,00', ['Kaksi työntekijää ja turvavarusteet.', 'Two workers and safety equipment.']],
        [['Lumen poiskuljetus', 'Snow haulage'], 'load', '140,00'],
      ]],
      [['Pihatyöt', 'Garden work'], ['', ''], [
        [['Haravointi ja lehtien poisto', 'Raking and leaf removal'], 'h', '54,00'],
        [['Pensasaitojen leikkuu', 'Hedge trimming'], 'h', '58,00'],
        [['Pihan kevätsiivous', 'Spring yard clean-up'], 'visit', '180,00', undefined, true],
      ]],
    ],
    created: { day: 90, time: '16:20', by: 'juha' },
    changed: { day: 20, time: '08:30', by: 'me' },
    version: 2,
  },
  {
    name: ['Matto- ja tekstiilipesu', 'Carpet and upholstery cleaning'],
    title: ['Matto- ja tekstiilipesu', 'Carpet and upholstery cleaning'],
    intro: ['Pesemme matot ja huonekalut paikan päällä tai pesulassamme.', 'We clean rugs and furniture on site or at our laundry.'],
    notes: ['Mattojen nouto ja palautus 25,00 € / kerta.', 'Rug pick-up and return €25.00 per visit.'],
    template: 'builtin-modern',
    priceEntry: 'gross',
    priceDisplay: 'gross',
    validity: () => ['', ''],
    categories: [
      [['Matot', 'Rugs'], ['', ''], [
        [['Villamaton pesu', 'Wool rug cleaning'], 'm2', '24,00'],
        [['Räsymaton pesu', 'Rag rug cleaning'], 'm2', '12,00'],
        [['Kokolattiamaton pesu', 'Fitted carpet cleaning'], 'm2', '6,50'],
      ]],
      [['Huonekalut', 'Furniture'], ['', ''], [
        [['Sohvan pesu', 'Sofa cleaning'], 'seat', '45,00', ['Märkäpesu, kuivumisaika noin 6 tuntia.', 'Wet cleaning; drying time about 6 hours.']],
        [['Nojatuolin pesu', 'Armchair cleaning'], 'pc', '55,00'],
        [['Patjan puhdistus', 'Mattress cleaning'], 'pc', '70,00'],
      ]],
    ],
    created: { day: 150, time: '11:00', by: 'maija' },
    changed: { day: 8, time: '13:15', by: 'maija' },
    version: 2,
  },
  {
    name: ['Rakennussiivous', 'Construction cleaning'],
    title: ['Rakennussiivous', 'Construction cleaning'],
    intro: ['Rakennus- ja remonttikohteiden siivoukset rakennusliikkeille.', 'Cleaning of building and renovation sites for contractors.'],
    notes: ['Hinnat arvonlisäverottomia. Käännetty verovelvollisuus soveltuu rakentamispalveluihin.', 'Prices exclude VAT. The reverse charge applies to construction services.'],
    template: 'business',
    priceEntry: 'net',
    priceDisplay: 'net',
    validity: (today) => [addDays(today, -75), ''],
    categories: [
      [['Rakennussiivous', 'Construction cleaning'], ['', ''], [
        [['Karkeasiivous', 'Rough cleaning'], 'm2', '2,40'],
        [['Hienosiivous', 'Fine cleaning'], 'm2', '3,20'],
        [['Loppusiivous', 'Final cleaning'], 'm2', '4,90'],
        [['Työmaakoppien siivous', 'Site cabin cleaning'], 'visit', '75,00'],
      ]],
    ],
    created: { day: 75, time: '15:45', by: 'anna' },
    version: 1,
  },
  {
    name: ['Joulusiivouskampanja', 'Christmas cleaning campaign'],
    title: ['Joulusiivous', 'Christmas cleaning'],
    intro: ['Puhdas koti jouluksi – varaa ajoissa.', 'A clean home for Christmas – book early.'],
    notes: ['Lahjakortti on voimassa 12 kuukautta.', 'The gift card is valid for 12 months.'],
    template: 'campaign',
    priceEntry: 'gross',
    priceDisplay: 'gross',
    validity: (today) => [addDays(today, -25), addDays(today, 17)],
    categories: [
      [['Joulupaketit', 'Christmas packages'], ['', ''], [
        [['Joulusiivous, kaksio', 'Christmas cleaning, one-bedroom flat'], 'visit', '199,00', undefined, true],
        [['Joulusiivous, kolmio', 'Christmas cleaning, two-bedroom flat'], 'visit', '259,00', undefined, true],
        [['Ikkunanpesu paketin yhteydessä', 'Window cleaning with a package'], 'window', '14,00'],
        [['Lahjakortti, 2 tuntia siivousta', 'Gift card, 2 hours of cleaning'], 'pc', '99,00'],
      ]],
    ],
    created: { day: 25, time: '09:00', by: 'maija' },
    changed: { day: 1, time: '16:30', by: 'me' },
    version: 3,
  },
  {
    name: ['Ilmanvaihtokanavien puhdistus (luonnos)', 'Ventilation duct cleaning (draft)'],
    title: ['Ilmanvaihtokanavien puhdistus', 'Ventilation duct cleaning'],
    intro: ['', ''],
    notes: ['', ''],
    template: 'house',
    priceEntry: 'net',
    priceDisplay: 'both',
    validity: () => ['', ''],
    categories: [],
    created: { day: 0, time: '10:30', by: 'juha' },
    version: 1,
  },
];

/** The histories of the three sample price lists of the web page (next year's cleaning, maintenance, other language). */
const SAMPLE_PLANS: (Plan & { template?: TemplateKey })[] = [
  { created: { day: 40, time: '10:15', by: 'maija' }, changed: { day: 0, time: '08:10', by: 'me' }, version: 4, template: 'house' },
  { created: { day: 120, time: '13:40', by: 'juha' }, changed: { day: 12, time: '15:05', by: 'juha' }, version: 3, template: 'business' },
  { created: { day: 35, time: '09:30', by: 'me' }, changed: { day: 3, time: '11:20', by: 'maija' }, version: 2 },
];

/** This year's cleaning price list, the sample list of the year before the next one. */
const PREVIOUS_YEAR_PLAN: Plan = { created: { day: 340, time: '10:30', by: 'anna' }, changed: { day: 100, time: '12:45', by: 'juha' }, version: 5 };

/** Templates were made once, long ago. */
const TEMPLATE_STAMP: Stamp = { day: 210, time: '09:00', by: 'anna' };

interface Marked {
  demo: number;
  demo_original: string | null;
  data: string;
}

/** Whether there is demo data, and how many demo records. */
export function demoStatus(db: Db): DemoStatus {
  const { n } = db.prepare('SELECT (SELECT COUNT(*) FROM records WHERE demo = 1) + (SELECT COUNT(*) FROM users WHERE demo = 1) AS n').get() as { n: number };
  return { present: n > 0, items: n };
}

/** The shared settings as the app creates them, in either language: the demo may then pick its own default template. */
function isDefaultSettings(s: SharedSettings): boolean {
  const fi = defaultSettings('fi').vatRates;
  const en = defaultSettings('en').vatRates;
  return (
    s.defaultTemplateId === DEFAULT_TEMPLATE_ID &&
    s.defaultCurrency === 'EUR' &&
    s.vatRates.length === fi.length &&
    s.vatRates.every((r, i) => r.basisPoints === fi[i]!.basisPoints && (r.label === fi[i]!.label || r.label === en[i]!.label)) &&
    s.defaultVatRateId === s.vatRates[0]?.id
  );
}

/** Company details nobody has entered yet (a logo alone is kept). */
const isEmptyCompany = (c: Company) => [c.name, c.businessId, c.address, c.phone, c.email, c.website].every((v) => !v.trim());

/**
 * Removes every demo record and nothing else, as the app's own pages would: a real price list that uses a demo
 * template switches to the default template, and settings that point at a demo template get the built-in default
 * template back. Settings and company details that the demo filled in get their earlier data back, unless someone has
 * changed them since (then they are the organisation's own). `userId` is the administrator who removes the data.
 */
export function removeDemo(db: Db, userId: number, now: Date): void {
  const ts = now.toISOString();
  transaction(db, () => {
    const demoTemplates = new Set((db.prepare("SELECT id FROM records WHERE kind = 'templates' AND demo = 1").all() as { id: string }[]).map((r) => r.id));
    const update = db.prepare('UPDATE records SET data = ?, version = version + 1, updated_at = ?, updated_by = ?, demo = 0, demo_original = NULL WHERE kind = ? AND id = ?');

    for (const kind of ['settings', 'company'] as const) {
      const row = db.prepare('SELECT demo, demo_original, data FROM records WHERE kind = ? AND id = ?').get(kind, SINGLE_ID) as Marked | undefined;
      if (!row) continue;
      if (row.demo) {
        update.run(row.demo_original ?? row.data, ts, userId, kind, SINGLE_ID);
      } else if (kind === 'settings') {
        const settings = JSON.parse(row.data) as SharedSettings;
        if (demoTemplates.has(settings.defaultTemplateId)) update.run(JSON.stringify({ ...settings, defaultTemplateId: DEFAULT_TEMPLATE_ID }), ts, userId, kind, SINGLE_ID);
      }
    }

    if (demoTemplates.size > 0) {
      const settingsRow = db.prepare("SELECT data FROM records WHERE kind = 'settings' AND id = ?").get(SINGLE_ID) as { data: string } | undefined;
      const fallback = settingsRow ? (JSON.parse(settingsRow.data) as SharedSettings).defaultTemplateId : DEFAULT_TEMPLATE_ID;
      const templateId = demoTemplates.has(fallback) ? DEFAULT_TEMPLATE_ID : fallback;
      const real = db.prepare("SELECT id, data FROM records WHERE kind = 'priceLists' AND demo = 0").all() as { id: string; data: string }[];
      for (const r of real) {
        const list = JSON.parse(r.data) as PriceList;
        if (demoTemplates.has(list.templateId)) update.run(JSON.stringify({ ...list, templateId, updatedAt: ts }), ts, userId, 'priceLists', r.id);
      }
    }

    db.prepare("DELETE FROM records WHERE demo = 1 AND kind IN ('templates', 'priceLists')").run();
    // Real records never name a demo person (they cannot sign in); if one did, the reference is cleared (SET NULL).
    db.prepare('DELETE FROM users WHERE demo = 1').run();
  });
}

/** A text of the demo in the language, with {year} and {next} filled in. */
const text = (pair: [string, string], lang: Language, year: number) => pair[lang === 'fi' ? 0 : 1].replaceAll('{year}', String(year)).replaceAll('{next}', String(year + 1));

/**
 * Replaces any demo data with a fresh set in `lang`, with dates relative to today in `tz`. Runs in one transaction.
 * `userId` is the administrator who asked for it: some price lists are theirs.
 */
export function addDemo(db: Db, opts: { userId: number; lang: Language; tz: string; now: Date; ensureDefaults: (lang: Language) => void }): DemoStatus {
  const { userId, lang, tz, now } = opts;
  const nowMs = now.getTime();
  const today = dateInZone(nowMs, tz);
  const year = Number(today.slice(0, 4));
  const dayStart = startOfDayInZone(today, tz);

  /** The instant of a stamp. Times later today than now move into the part of today that has passed, in order. */
  const at = (s: Stamp): string => {
    const ms = instantInZone(addDays(today, -s.day), s.time, tz);
    if (ms <= nowMs) return new Date(ms).toISOString();
    if (s.day > 0) return new Date(nowMs).toISOString();
    const [h = 0, m = 0] = s.time.split(':').map(Number);
    return new Date(dayStart + Math.floor(((nowMs - dayStart) * (h * 60 + m)) / (24 * 60))).toISOString();
  };

  return transaction(db, () => {
    removeDemo(db, userId, now);
    opts.ensureDefaults(lang);
    const ts = now.toISOString();

    const counts = db.prepare("SELECT SUM(kind = 'templates') AS templates, SUM(kind = 'priceLists') AS lists FROM records").get() as { templates: number | null; lists: number | null };
    const listCount = OWN_LISTS.length + SAMPLE_PLANS.length + 1;
    if ((counts.lists ?? 0) + listCount > LIMITS.priceLists || (counts.templates ?? 0) + TEMPLATES.length > LIMITS.templates) {
      throw new HttpError(400, 'There is no room for the demo data: too many price lists or templates', 'limit');
    }

    // People: the administrator and three example people who cannot sign in.
    const ids: Record<Who, number> = { me: userId, maija: 0, juha: 0, anna: 0 };
    const taken = db.prepare('SELECT 1 FROM users WHERE email = ?');
    const addUser = db.prepare('INSERT INTO users (oidc_subject, email, name, role, disabled, demo, created_at, updated_at) VALUES (NULL, ?, ?, ?, 1, 1, ?, ?)');
    for (const p of PEOPLE) {
      let email = p.email;
      for (let i = 2; taken.get(email); i += 1) email = p.email.replace('@', `${i}@`);
      ids[p.key] = Number(addUser.run(email, p.name, p.role, ts, ts).lastInsertRowid);
    }

    const insert = db.prepare(
      'INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)',
    );

    // Templates.
    const templateIds = {} as Record<TemplateKey, string>;
    const realTemplates = (db.prepare("SELECT id FROM records WHERE kind = 'templates'").all() as { id: string }[]).map((r) => r.id);
    for (const t of TEMPLATES) {
      const template = validateTemplate({ id: newId(), name: t.name[lang], builtIn: false, ...t.values });
      templateIds[t.key] = template.id;
      const when = at(TEMPLATE_STAMP);
      insert.run('templates', template.id, JSON.stringify(template), 1, when, ids[TEMPLATE_STAMP.by], when, ids[TEMPLATE_STAMP.by]);
    }
    const allTemplates = [...realTemplates, ...Object.values(templateIds)];

    // Settings and company details, only while nobody has set them.
    const fillIn = db.prepare(
      'UPDATE records SET data = ?, version = version + 1, updated_at = ?, updated_by = ?, demo = 1, demo_original = data WHERE kind = ? AND id = ?',
    );
    const settingsRow = db.prepare("SELECT data FROM records WHERE kind = 'settings' AND id = ?").get(SINGLE_ID) as { data: string };
    let shared = JSON.parse(settingsRow.data) as SharedSettings;
    if (isDefaultSettings(shared)) {
      shared = { ...shared, defaultTemplateId: templateIds.house };
      fillIn.run(JSON.stringify(shared), ts, userId, 'settings', SINGLE_ID);
    }
    const companyRow = db.prepare("SELECT data FROM records WHERE kind = 'company' AND id = ?").get(SINGLE_ID) as { data: string };
    const company = JSON.parse(companyRow.data) as Company;
    if (isEmptyCompany(company)) fillIn.run(JSON.stringify({ ...COMPANY[lang], logo: company.logo }), ts, userId, 'company', SINGLE_ID);

    // Price lists: the web page's samples, this year's version of the first one, and the company's own lists.
    const settings: Settings = { ...shared, language: lang };
    const rateId = (bp: number) => settings.vatRates.find((r) => r.basisPoints === bp)?.id ?? settings.defaultVatRateId;
    const template = (key: string) => (key in templateIds ? templateIds[key as TemplateKey] : key);
    const lists: { list: PriceList; plan: Plan }[] = [];

    samplePriceLists(settings, lang, new Date(year, 5, 15)).forEach((list, i) => {
      const plan = SAMPLE_PLANS[i]!;
      lists.push({ list: plan.template ? { ...list, templateId: templateIds[plan.template] } : list, plan });
    });
    const [thisYear] = samplePriceLists(settings, lang, new Date(year - 1, 5, 15));
    lists.push({ list: thisYear!, plan: PREVIOUS_YEAR_PLAN });

    for (const d of OWN_LISTS) {
      const [validFrom, validUntil] = d.validity(today, year);
      lists.push({
        plan: d,
        list: {
          id: newId(),
          name: text(d.name, lang, year),
          title: text(d.title, lang, year),
          intro: text(d.intro, lang, year),
          notes: text(d.notes, lang, year),
          validFrom,
          validUntil,
          currency: settings.defaultCurrency,
          language: lang,
          templateId: template(d.template),
          priceEntry: d.priceEntry,
          priceDisplay: d.priceDisplay,
          categories: d.categories.map(([name, description, rows]) =>
            newCategory({
              name: text(name, lang, year),
              description: text(description, lang, year),
              rows: rows.map(([rowName, unit, price, rowDescription, from]) =>
                newRow(settings, {
                  name: text(rowName, lang, year),
                  unit: UNITS[unit][lang === 'fi' ? 0 : 1],
                  price: parseMoney(price) ?? 0,
                  description: rowDescription ? text(rowDescription, lang, year) : '',
                  vatRateId: rateId(2550),
                  fromPrice: from ?? false,
                }),
              ),
            }),
          ),
          createdAt: ts,
          updatedAt: ts,
        },
      });
    }

    for (const { list, plan } of lists) {
      const created = at(plan.created);
      const changed = plan.changed ? at(plan.changed) : created;
      const stored = validatePriceList({ ...list, createdAt: created, updatedAt: changed }, shared, allTemplates);
      insert.run('priceLists', stored.id, JSON.stringify(stored), plan.version, created, ids[plan.created.by], changed, ids[(plan.changed ?? plan.created).by]);
    }
    return demoStatus(db);
  });
}
