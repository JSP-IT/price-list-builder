import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/domain/defaults';
import { samplePriceLists } from '../src/domain/samples';
import type { PriceList } from '../src/domain/types';

const settings = defaultSettings('fi');

/** Everything about a list that does not depend on its language. */
const shape = (list: PriceList) => ({
  templateId: list.templateId,
  priceEntry: list.priceEntry,
  priceDisplay: list.priceDisplay,
  validFrom: list.validFrom,
  validUntil: list.validUntil,
  hasIntro: list.intro !== '',
  hasNotes: list.notes !== '',
  sentences: [list.intro, list.notes].map((s) => s.split(/[.!?](\s|$)/).filter((p) => p.trim()).length),
  categories: list.categories.map((c) => ({
    hasDescription: c.description !== '',
    rows: c.rows.map((r) => ({ price: r.price, vatRateId: r.vatRateId, fromPrice: r.fromPrice, hasDescription: r.description !== '' })),
  })),
});

describe('sample price lists', () => {
  it('are the same lists in Finnish and in English', () => {
    const fi = samplePriceLists(settings, 'fi');
    const en = samplePriceLists(settings, 'en');
    expect(fi.map((l) => l.language)).toEqual(['fi', 'fi', 'en']);
    expect(en.map((l) => l.language)).toEqual(['en', 'en', 'fi']);
    expect(fi.map(shape)).toEqual(en.map(shape));
    // The list in the other language is the same as the first list of the other set.
    expect(fi[2]!.categories.map((c) => c.name)).toEqual(en[0]!.categories.map((c) => c.name));
    expect(en[2]!.categories.map((c) => c.name)).toEqual(fi[0]!.categories.map((c) => c.name));
  });

  it('are newest first in the order they are listed, so the list of price lists always shows them in that order', () => {
    for (const language of ['fi', 'en'] as const) {
      const lists = samplePriceLists(settings, language);
      const shown = [...lists].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      expect(shown.map((l) => l.id)).toEqual(lists.map((l) => l.id));
      expect(new Set(lists.map((l) => l.updatedAt)).size).toBe(lists.length);
      for (const l of lists) expect(l.createdAt).toBe(l.updatedAt);
    }
  });
});
