import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { fi } from '../src/i18n/fi';

/** The JSP-IT apps: the English and the Finnish name. The two languages never mix. */
const NAMES = [
  ['Business Checklists', 'Tarkistuslistat'],
  ['Meeting Minutes', 'Kokousmuistio'],
  ['Office Booking', 'Tilavaraus'],
  ['Contract Reminder', 'Sopimusmuistuttaja'],
  ['Document Expiry Tracker', 'Asiakirjaseuranta'],
  ['Employee Onboarding', 'Perehdytys'],
  ['Quotation Calculator', 'Tarjouslaskuri'],
  ['Business Calendar', 'Vuosikello'],
  ['Price List Builder', 'Hinnastotyökalu'],
  ['Equipment Checkout', 'Lainausrekisteri'],
  ['Handover Log', 'Vuoronvaihto'],
  ['Cashflow Planner', 'Kassavirtasuunnittelu'],
  ['Staff Manager', 'Henkilöstö'],
  ['Timesheet', 'Tuntikirjaus'],
  ['Expense Calculator', 'Kululaskuri'],
  ['CSV and Excel Toolbox', 'CSV- ja Excel-työkalut'],
  ['Stock Counter', 'Inventaariolaskuri'],
  ['Mileage Tracker', 'Ajopäiväkirja'],
] as const;

describe('the names of the apps', () => {
  it('are never mixed in the texts, and neither an app nor the suite has "JSP" in front', () => {
    expect(NAMES).toHaveLength(18);
    const found = (texts: Record<string, string>, names: string[]) =>
      Object.values(texts)
        .map((text) => text.replace(/https?:\/\/\S+/g, ''))
        .filter((text) => names.some((name) => text.includes(name)) || /JSP-(?!IT Solutions)/.test(text));
    expect(found(fi, NAMES.map(([english]) => english))).toEqual([]);
    expect(found(en, NAMES.map(([, finnish]) => finnish))).toEqual([]);
    expect([en['app.name'], fi['app.name']]).toEqual(['Price List Builder', 'Hinnastotyökalu']);
    expect([en['nav.suite'], fi['nav.suite']]).toEqual(['Business Suite', 'Business Suite']);
  });
});
