// The catalog for the other apps of JSP-IT Business Suite (GET /api/suite/catalog, integration contract version 1):
// the priced rows of the price lists, so that for example Quotation Calculator can add a product with its price to a
// quotation. Every role may open every price list, so the catalog is the same for everyone with access. The same
// endpoint looks up items by their ids, so that such an app can tell when a price has changed since it took the item.
//
// How the app's model maps to a catalog item:
// - A price list has categories (the headings of the document), each with rows. Only rows are items: categories,
//   the list's introduction and notes are text, not items. A row without a name (a row added but not filled in) is
//   left out. A row with a name is an item even if its price is 0.
// - The row's price is stored in cents, excluding or including VAT as the list says (priceEntry). The item's price
//   is that entered price as a decimal string, and vatIncluded is true when the list's prices are entered including
//   VAT. The other price is never sent, because the app calculates it from the entered one with rounding.
// - The VAT rate is the row's own (one of the organisation's shared VAT rates), sent in percent; null only if the
//   rate cannot be found, which the app's validation does not allow.
// - The currency is the list's. A starting price ("from 45,00 €") is sent as the price without the "from".
import { createHash } from 'node:crypto';
import type { Db } from '../db/database.ts';
import type { Language, PriceList, SharedSettings } from '../shared.ts';
import { listUrl } from './suite.ts';

export interface CatalogItem {
  id: string;
  list: { id: string; name: string };
  name: string;
  description: string;
  unit: string;
  price: string;
  currency: string;
  vatRate: string | null;
  vatIncluded: boolean;
  url: string;
}

/** The search text is at most this long; the answer has DEFAULT_LIMIT items unless the caller asks 1 to MAX_LIMIT. */
export const MAX_QUERY_LENGTH = 100;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;

/** At most this many item ids can be looked up at once (`ids`), the most items of one answer. */
export const MAX_IDS = MAX_LIMIT;

/** An item id as the contract defines it. */
export const ITEM_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

const unnamed: Record<Language, string> = { en: '(no name)', fi: '(nimetön)' };

/** Cents as a decimal string with a dot: 4250 is "42.50". */
export function decimalOfCents(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** Basis points as a percentage with a dot and no trailing zeros: 2550 is "25.5", 1000 is "10", 0 is "0". */
export function percentOfBasisPoints(basisPoints: number): string {
  const fraction = basisPoints % 100;
  return `${Math.floor(basisPoints / 100)}${fraction ? `.${String(fraction).padStart(2, '0').replace(/0$/, '')}` : ''}`;
}

/** The item id: "<list id>:<row id>", or a hash of it when that would be longer than the contract's 80 characters. */
export function catalogItemId(listId: string, rowId: string): string {
  const id = `${listId}:${rowId}`;
  // Without a colon, a hashed id can never be the same as an unhashed one.
  return id.length <= 80 ? id : `item-${createHash('sha256').update(id).digest('hex').slice(0, 40)}`;
}

/**
 * The priced rows of all price lists whose name or description contains `query` (case-insensitive; empty: all),
 * sorted by the price list's name and then by the row's place in the list, at most `limit` items. With `ids`, only the
 * items with those ids: a caller that added items earlier, such as a quotation's rows, looks up their current prices.
 * An id that no longer exists (the row or the list was removed, or the row lost its name) is simply not in the answer.
 */
export function catalogItems(db: Db, lang: Language, publicUrl: string, query: string, limit: number, ids?: ReadonlySet<string>): CatalogItem[] {
  const settings = db.prepare("SELECT data FROM records WHERE kind = 'settings' AND id = 'default'").get() as { data: string } | undefined;
  const vatRates = new Map((settings ? (JSON.parse(settings.data) as SharedSettings).vatRates : []).map((v) => [v.id, v.basisPoints]));
  const needle = query.trim().toLocaleLowerCase();
  const matches = (text: string) => !needle || text.toLocaleLowerCase().includes(needle);

  // Sort by name first, from the stored names only, so that only the lists needed for `limit` items are read whole.
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const lists = (
    db
      .prepare("SELECT id, json_extract(data, '$.name') AS name, json_extract(data, '$.title') AS title FROM records WHERE kind = 'priceLists'")
      .all() as { id: string; name: unknown; title: unknown }[]
  )
    .map((r) => ({ id: r.id, name: (typeof r.name === 'string' && r.name.trim()) || (typeof r.title === 'string' && r.title.trim()) || unnamed[lang] }))
    .sort((a, b) => collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const items: CatalogItem[] = [];
  const read = db.prepare("SELECT data FROM records WHERE kind = 'priceLists' AND id = ?");
  for (const entry of lists) {
    const row = read.get(entry.id) as { data: string } | undefined;
    if (!row) continue;
    const list = JSON.parse(row.data) as PriceList;
    for (const category of list.categories) {
      for (const r of category.rows) {
        const name = r.name.trim();
        if (!name) continue;
        const description = r.description.trim();
        if (!matches(name) && !matches(description)) continue;
        const id = catalogItemId(list.id, r.id);
        if (ids && !ids.has(id)) continue;
        const basisPoints = vatRates.get(r.vatRateId);
        items.push({
          id,
          list: { id: list.id, name: entry.name },
          name,
          description,
          unit: r.unit.trim(),
          price: decimalOfCents(r.price),
          currency: list.currency,
          vatRate: basisPoints === undefined ? null : percentOfBasisPoints(basisPoints),
          vatIncluded: list.priceEntry === 'gross',
          url: listUrl(publicUrl, list.id),
        });
        if (items.length >= limit) return items;
      }
    }
  }
  return items;
}
