// Sample data: a fictional property services company with three price lists. Loaded from the empty start page, so
// a new user can see a finished price list at once. Names, numbers and addresses are invented.

import { newCategory, newPriceList, newRow } from './defaults.ts';
import { parseMoney } from './money.ts';
import type { Company, Language, PriceList, Settings } from './types.ts';

type SampleRow = [name: string, unit: string, price: string, description?: string, vat?: number, from?: boolean];
type SampleCategory = [name: string, description: string, rows: SampleRow[]];

interface SampleList {
  name: string;
  title: string;
  intro: string;
  notes: string;
  language: Language;
  templateId: string;
  priceEntry: PriceList['priceEntry'];
  priceDisplay: PriceList['priceDisplay'];
  categories: SampleCategory[];
}

const COMPANY: Record<Language, Omit<Company, 'logo'>> = {
  fi: {
    name: 'Kirkas Kiinteistöpalvelut Oy',
    businessId: '1234567-8',
    address: 'Esimerkkikatu 12 B\n00100 Helsinki',
    phone: '+358 40 123 4567',
    email: 'myynti@example.com',
    website: 'www.example.com',
  },
  en: {
    name: 'Brightway Property Services Ltd',
    businessId: '1234567-8',
    address: '12 Example Street\n00100 Helsinki, Finland',
    phone: '+358 40 123 4567',
    email: 'sales@example.com',
    website: 'www.example.com',
  },
};

const CLEANING_FI: SampleCategory[] = [
  ['Kotisiivous', 'Siivoojamme tuovat mukanaan välineet ja ympäristömerkityt aineet.', [
    ['Ylläpitosiivous', 'h', '52,00', 'Imurointi, pintojen pyyhintä, keittiö ja märkätilat.'],
    ['Perusteellinen siivous', 'h', '58,00', 'Ylläpitosiivouksen lisäksi kaapistojen ulkopinnat, ovet ja listat.'],
    ['Muuttosiivous, kaksio', 'kerta', '290,00', 'Kaikki pinnat, kaapit sisältä, kodinkoneet ja ikkunat sisäpuolelta.', undefined, true],
    ['Muuttosiivous, kolmio', 'kerta', '380,00', undefined, undefined, true],
  ]],
  ['Ikkunanpesu', '', [
    ['Ikkunanpesu, kerrostalo', 'ikkuna', '18,00', 'Sisä- ja ulkopinnat sekä välit.'],
    ['Ikkunanpesu, omakotitalo', 'ikkuna', '22,00'],
    ['Parvekelasien pesu', 'lasi', '9,50'],
  ]],
  ['Lisäpalvelut', '', [
    ['Uunin ja liesituulettimen puhdistus', 'kerta', '69,00'],
    ['Jääkaapin pesu', 'kerta', '39,00'],
    ['Tekstiilisohvan pesu', 'istuin', '45,00', 'Märkäpesu, kuivumisaika noin 6 tuntia.'],
    ['Avainten säilytys', 'kk', '6,00'],
  ]],
];

const MAINTENANCE_FI: SampleCategory[] = [
  ['Kiinteistöhuolto', 'Sopimusasiakkaiden työt tehdään arkisin klo 7–16.', [
    ['Huoltomiehen työ', 'h', '58,00'],
    ['Vikakorjaus, sopimusasiakas', 'h', '62,00', 'Hanojen, lukkojen ja valaisinten korjaukset.'],
    ['Lämmönjakohuoneen tarkastus', 'kerta', '85,00'],
    ['Ilmanvaihdon suodattimien vaihto', 'kpl', '24,00', 'Hinta ilman suodatinta.'],
  ]],
  ['Ulkoalueet', '', [
    ['Lumityöt traktorilla', 'h', '95,00'],
    ['Lumityöt käsin', 'h', '52,00'],
    ['Hiekoitus', 'kerta', '45,00', 'Sisältää hiekoitussepelin.'],
    ['Nurmikon leikkuu', 'h', '56,00'],
  ]],
  ['Päivystys', 'Päivystys palvelee vuorokauden ympäri, myös viikonloppuisin.', [
    ['Päivystyskäynti arkisin klo 16–22', 'kerta', '120,00'],
    ['Päivystyskäynti yöllä ja viikonloppuisin', 'kerta', '180,00'],
    ['Lisätunti päivystyskäynnillä', 'h', '78,00'],
  ]],
];

const CLEANING_EN: SampleCategory[] = [
  ['Home cleaning', 'Our cleaners bring their own equipment and eco-labelled products.', [
    ['Regular cleaning', 'h', '52.00', 'Vacuuming, dusting, kitchen and bathrooms.'],
    ['Deep cleaning', 'h', '58.00', 'Regular cleaning plus cabinet fronts, doors and skirting boards.'],
    ['Move-out cleaning, 1-bedroom flat', 'visit', '290.00', 'All surfaces, cabinets inside, appliances and windows from inside.', undefined, true],
    ['Move-out cleaning, 2-bedroom flat', 'visit', '380.00', undefined, undefined, true],
  ]],
  ['Window cleaning', '', [
    ['Window cleaning, apartment', 'window', '18.00', 'Inside, outside and between the panes.'],
    ['Window cleaning, house', 'window', '22.00'],
    ['Balcony glazing', 'pane', '9.50'],
  ]],
  ['Extras', '', [
    ['Oven and cooker hood cleaning', 'visit', '69.00'],
    ['Fridge cleaning', 'visit', '39.00'],
    ['Fabric sofa cleaning', 'seat', '45.00', 'Wet cleaning; drying time about 6 hours.'],
    ['Key holding', 'month', '6.00'],
  ]],
];

const MAINTENANCE_EN: SampleCategory[] = [
  ['Property maintenance', 'Work for contract customers is done on weekdays 7 am – 4 pm.', [
    ['Caretaker work', 'h', '58.00'],
    ['Repairs, contract customer', 'h', '62.00', 'Taps, locks and light fittings.'],
    ['Heating room inspection', 'visit', '85.00'],
    ['Ventilation filter change', 'pc', '24.00', 'Price without the filter.'],
  ]],
  ['Outdoor areas', '', [
    ['Snow clearing by tractor', 'h', '95.00'],
    ['Snow clearing by hand', 'h', '52.00'],
    ['Gritting', 'visit', '45.00', 'Includes the grit.'],
    ['Lawn mowing', 'h', '56.00'],
  ]],
  ['On-call service', 'Available around the clock, weekends included.', [
    ['Call-out on weekdays 4 pm – 10 pm', 'visit', '120.00'],
    ['Call-out at night and at weekends', 'visit', '180.00'],
    ['Extra hour during a call-out', 'h', '78.00'],
  ]],
];

const LISTS: Record<Language, SampleList[]> = {
  fi: [
    {
      name: 'Siivouspalvelut 2027',
      title: 'Siivouspalvelut 2027',
      intro: 'Kotisiivous, ikkunanpesu ja lisäpalvelut pääkaupunkiseudulla.',
      notes: 'Laskutamme alkavilta puolilta tunneilta, vähimmäisveloitus 2 tuntia. Peruutukset viimeistään edellisenä arkipäivänä klo 12.',
      language: 'fi',
      templateId: 'builtin-classic',
      priceEntry: 'gross',
      priceDisplay: 'gross',
      categories: CLEANING_FI,
    },
    {
      name: 'Kiinteistöhuolto yritysasiakkaille',
      title: 'Kiinteistöhuollon hinnasto',
      intro: 'Hinnat taloyhtiöille ja yrityksille. Sopimusasiakkaille räätälöimme kiinteän kuukausihinnan.',
      notes: 'Maksuehto 14 päivää netto. Matkakulut sisältyvät hintoihin Helsingissä, Espoossa ja Vantaalla.',
      language: 'fi',
      templateId: 'builtin-modern',
      priceEntry: 'net',
      priceDisplay: 'both',
      categories: MAINTENANCE_FI,
    },
    {
      name: 'Cleaning services 2027 (English)',
      title: 'Cleaning services 2027',
      intro: 'Home cleaning, window cleaning and extras in the Helsinki region.',
      notes: 'Billed in half hours, minimum charge 2 hours.',
      language: 'en',
      templateId: 'builtin-elegant',
      priceEntry: 'gross',
      priceDisplay: 'gross',
      categories: CLEANING_EN,
    },
  ],
  en: [
    {
      name: 'Cleaning services 2027',
      title: 'Cleaning services 2027',
      intro: 'Home cleaning, window cleaning and extras in the Helsinki region.',
      notes: 'Billed in half hours, minimum charge 2 hours. Cancel by noon on the previous working day.',
      language: 'en',
      templateId: 'builtin-classic',
      priceEntry: 'gross',
      priceDisplay: 'gross',
      categories: CLEANING_EN,
    },
    {
      name: 'Property maintenance for businesses',
      title: 'Property maintenance price list',
      intro: 'Prices for housing companies and businesses. Contract customers get a fixed monthly price on request.',
      notes: 'Payment terms 14 days net. Travel within Helsinki, Espoo and Vantaa is included.',
      language: 'en',
      templateId: 'builtin-modern',
      priceEntry: 'net',
      priceDisplay: 'both',
      categories: MAINTENANCE_EN,
    },
    {
      name: 'Siivouspalvelut 2027 (suomeksi)',
      title: 'Siivouspalvelut 2027',
      intro: 'Kotisiivous, ikkunanpesu ja lisäpalvelut pääkaupunkiseudulla.',
      notes: 'Laskutamme alkavilta puolilta tunneilta, vähimmäisveloitus 2 tuntia.',
      language: 'fi',
      templateId: 'builtin-elegant',
      priceEntry: 'gross',
      priceDisplay: 'gross',
      categories: CLEANING_FI,
    },
  ],
};

export function sampleCompany(language: Language): Omit<Company, 'logo'> {
  return { ...COMPANY[language] };
}

/**
 * The sample price lists, valid for the next calendar year. The Finnish and English sets are translations of each
 * other. Each list is a millisecond older than the one before it, so the newest-first list of price lists always
 * shows them in this order.
 */
export function samplePriceLists(settings: Settings, language: Language, today = new Date()): PriceList[] {
  const year = today.getFullYear() + 1;
  const rateFor = (bp: number | undefined) => settings.vatRates.find((r) => r.basisPoints === (bp ?? 2550))?.id ?? settings.defaultVatRateId;
  return LISTS[language].map((sample, i) => {
    const list = newPriceList(settings, sample.name.replace('2027', String(year)), sample.language);
    const created = new Date(today.getTime() - i).toISOString();
    return {
      ...list,
      createdAt: created,
      updatedAt: created,
      title: sample.title.replace('2027', String(year)),
      intro: sample.intro,
      notes: sample.notes,
      validFrom: `${year}-01-01`,
      validUntil: `${year}-12-31`,
      templateId: sample.templateId,
      priceEntry: sample.priceEntry,
      priceDisplay: sample.priceDisplay,
      categories: sample.categories.map(([name, description, rows]) =>
        newCategory({
          name,
          description,
          rows: rows.map(([rowName, unit, price, rowDescription, vat, from]) =>
            newRow(settings, {
              name: rowName,
              unit,
              price: parseMoney(price) ?? 0,
              description: rowDescription ?? '',
              vatRateId: rateFor(vat),
              fromPrice: from ?? false,
            }),
          ),
        }),
      ),
    };
  });
}
