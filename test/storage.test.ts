import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { BUILT_IN_TEMPLATES, newPriceList } from '../src/domain/defaults';
import { samplePriceLists } from '../src/domain/samples';
import { Database } from '../src/storage/db';
import { AppStore } from '../src/storage/store';

async function open(factory: IDBFactory) {
  return AppStore.open('fi', await Database.open('test', factory), 5);
}

describe('storage in IndexedDB', () => {
  it('starts with default settings and keeps them', async () => {
    const factory = new IDBFactory();
    const store = await open(factory);
    expect(store.data.settings.language).toBe('fi');
    expect(store.data.settings.vatRates.map((r) => r.basisPoints)).toEqual([2550, 1350, 1000, 0]);
    expect(store.templates.slice(0, BUILT_IN_TEMPLATES.length)).toEqual(BUILT_IN_TEMPLATES);
    const again = await open(factory);
    expect(again.data.settings).toEqual(store.data.settings);
  });

  it('writes changes after a short delay and on flush, and reads them back', async () => {
    const factory = new IDBFactory();
    const store = await open(factory);
    const list = newPriceList(store.data.settings, 'Hinnasto', 'fi');
    store.addList(list);
    expect(store.getState().status).toBe('saving');
    store.updateList(list.id, (l) => ({ ...l, title: 'Uusi otsikko' }));
    store.updateCompany((c) => ({ ...c, name: 'Yritys Oy' }));
    await store.flush();
    expect(store.getState().status).toBe('saved');

    const reopened = await open(factory);
    expect(reopened.data.priceLists).toHaveLength(1);
    expect(reopened.data.priceLists[0]!.title).toBe('Uusi otsikko');
    expect(reopened.data.company.name).toBe('Yritys Oy');
  });

  it('notifies subscribers with a new state object on every change', async () => {
    const store = await open(new IDBFactory());
    const states: unknown[] = [];
    store.subscribe(() => states.push(store.getState()));
    const before = store.getState();
    store.updateSettings((s) => ({ ...s, defaultCurrency: 'SEK' }));
    expect(store.getState()).not.toBe(before);
    expect(states.length).toBeGreaterThan(0);
    await store.flush();
  });

  it('keeps sample lists, duplicates them with new ids and deletes them', async () => {
    const factory = new IDBFactory();
    const store = await open(factory);
    const [first, second] = samplePriceLists(store.data.settings, 'fi');
    store.addList(first!);
    store.addList(second!);
    const copy = store.duplicateList(first!.id, 'Kopio')!;
    expect(copy.id).not.toBe(first!.id);
    expect(copy.categories[0]!.id).not.toBe(first!.categories[0]!.id);
    expect(copy.categories[0]!.rows.map((r) => r.name)).toEqual(first!.categories[0]!.rows.map((r) => r.name));
    store.deleteList(second!.id);
    await store.flush();

    const reopened = await open(factory);
    expect(reopened.data.priceLists.map((l) => l.name).sort()).toEqual([first!.name, 'Kopio'].sort());
    expect(reopened.data.priceLists.find((l) => l.id === first!.id)).toEqual(first);
  });

  it('never changes built-in templates, and moves lists off a deleted template', async () => {
    const factory = new IDBFactory();
    const store = await open(factory);
    store.saveTemplate({ ...BUILT_IN_TEMPLATES[0]!, accentColor: '#000000' });
    expect(store.templateFor('builtin-classic').accentColor).toBe(BUILT_IN_TEMPLATES[0]!.accentColor);

    const own = { ...BUILT_IN_TEMPLATES[1]!, id: 'own', name: 'Oma', builtIn: false };
    store.saveTemplate(own);
    store.updateSettings((s) => ({ ...s, defaultTemplateId: 'own' }));
    const list = { ...newPriceList(store.data.settings, 'L', 'fi'), templateId: 'own' };
    store.addList(list);
    store.deleteTemplate('own');
    await store.flush();

    const reopened = await open(factory);
    expect(reopened.data.templates).toEqual([]);
    expect(reopened.data.settings.defaultTemplateId).toBe('builtin-classic');
    expect(reopened.data.priceLists[0]!.templateId).toBe('builtin-classic');
  });

  it('tells which VAT rates are in use', async () => {
    const store = await open(new IDBFactory());
    const [list] = samplePriceLists(store.data.settings, 'fi');
    store.addList(list!);
    const general = store.data.settings.vatRates.find((r) => r.basisPoints === 2550)!;
    const zero = store.data.settings.vatRates.find((r) => r.basisPoints === 0)!;
    expect(store.isVatRateUsed(general.id)).toBe(true);
    expect(store.isVatRateUsed(zero.id)).toBe(false);
    await store.flush();
  });

  it('replaces all data in one step', async () => {
    const factory = new IDBFactory();
    const store = await open(factory);
    store.addList(newPriceList(store.data.settings, 'Vanha', 'fi'));
    await store.flush();
    const replacement = { ...store.data, priceLists: [newPriceList(store.data.settings, 'Uusi', 'en')] };
    await store.replaceAll(replacement);
    const reopened = await open(factory);
    expect(reopened.data.priceLists.map((l) => l.name)).toEqual(['Uusi']);
  });

  it('reports a failed write', async () => {
    const db = await Database.open('fail', new IDBFactory());
    const store = await AppStore.open('en', db, 5);
    db.close();
    store.updateCompany((c) => ({ ...c, name: 'X' }));
    await store.flush();
    expect(store.getState().status).toBe('error');
  });
});
