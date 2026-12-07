// What this app shows on the JSP Business Suite dashboard (integration contract version 1): a few numbers (summary)
// and the price lists created or changed during a day (the "Today" feed). Every role may open every price list, so
// both show the same for everyone.
import { createHash } from 'node:crypto';
import type { Db } from '../db/database.ts';
import { rowCount, type Language, type PriceList } from '../shared.ts';
import { addDays, formatInZone, startOfDayInZone } from './dates.ts';

export type Tone = 'neutral' | 'good' | 'warning' | 'danger';

export interface SummaryItem {
  id: string;
  label: string;
  value: number;
  tone: Tone;
  url: string;
}

export interface FeedItem {
  id: string;
  kind: 'agenda' | 'activity';
  time: string;
  allDay: boolean;
  end?: string;
  title: string;
  detail?: string;
  tone: Tone;
  url: string;
}

/** The day of the feed: a calendar date and the IANA time zone that defines it. */
export interface FeedDay {
  date: string;
  tz: string;
}

/** At most this many items in a feed answer. */
export const MAX_FEED_ITEMS = 50;

/** Price lists changed within this many days count as recently changed. */
export const RECENT_DAYS = 30;

const summaryLabels: Record<Language, Record<'price_lists' | 'changed_recently' | 'without_rows', string>> = {
  en: {
    price_lists: 'Price lists',
    changed_recently: `Price lists changed in the last ${RECENT_DAYS} days`,
    without_rows: 'Price lists without rows',
  },
  fi: {
    price_lists: 'Hinnastot',
    changed_recently: `Viimeisen ${RECENT_DAYS} päivän aikana muutetut hinnastot`,
    without_rows: 'Hinnastot ilman rivejä',
  },
};

const feedLabels: Record<Language, Record<'created' | 'changed' | 'createdBy' | 'changedBy' | 'unnamed', string>> = {
  en: {
    created: 'Price list created: {name}',
    changed: 'Price list changed: {name}',
    createdBy: 'Created by {name}',
    changedBy: 'Changed by {name}',
    unnamed: '(no name)',
  },
  fi: {
    created: 'Hinnasto luotu: {name}',
    changed: 'Hinnasto muutettu: {name}',
    createdBy: 'Luoja: {name}',
    changedBy: 'Muuttaja: {name}',
    unnamed: '(nimetön)',
  },
};

const fill = (text: string, params: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => params[k] ?? m);

/** Plain text of at most `max` characters, cut with an ellipsis. */
export const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** The app's pages: the client uses hash addresses (#/lists/<id>). */
export const listsUrl = (publicUrl: string) => `${publicUrl}/#/`;
export const listUrl = (publicUrl: string, id: string) => `${publicUrl}/#/lists/${encodeURIComponent(id)}`;

/** Up to four counts of the organisation's price lists, each linking to the list of price lists. */
export function suiteSummaryItems(db: Db, lang: Language, publicUrl: string, now: Date): SummaryItem[] {
  const rows = db.prepare("SELECT data, updated_at FROM records WHERE kind = 'priceLists'").all() as { data: string; updated_at: string }[];
  const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString();
  const recent = rows.filter((r) => r.updated_at >= since).length;
  const empty = rows.filter((r) => rowCount(JSON.parse(r.data) as PriceList) === 0).length;
  const l = summaryLabels[lang];
  const url = listsUrl(publicUrl);
  return [
    { id: 'price_lists', label: l.price_lists, value: rows.length, tone: 'neutral', url },
    { id: 'changed_recently', label: l.changed_recently, value: recent, tone: 'neutral', url },
    { id: 'without_rows', label: l.without_rows, value: empty, tone: 'neutral', url },
  ];
}

/** A feed id from a price list id: ids of the app may have capitals, which feed ids may not. */
function feedId(id: string, what: string): string {
  const safe = /^[a-z0-9_-]{1,64}$/.test(id) ? id : createHash('sha256').update(id).digest('hex').slice(0, 40);
  return `list:${safe}:${what}`;
}

/**
 * The price lists created or changed during the day, up to now, with who did it. A list created and changed again the
 * same day has both. The app has no agenda: price lists have no due dates.
 */
export function suiteFeedItems(db: Db, lang: Language, publicUrl: string, day: FeedDay, now: Date): FeedItem[] {
  const l = feedLabels[lang];
  const start = new Date(startOfDayInZone(day.date, day.tz)).toISOString();
  const endMs = Math.min(startOfDayInZone(addDays(day.date, 1), day.tz), now.getTime() + 1);
  const end = new Date(Math.max(Date.parse(start), endMs)).toISOString();
  const rows = db
    .prepare(
      `SELECT r.id, r.data, r.version, r.created_at, r.updated_at, cu.name AS created_by_name, uu.name AS updated_by_name
         FROM records r
         LEFT JOIN users cu ON cu.id = r.created_by
         LEFT JOIN users uu ON uu.id = r.updated_by
        WHERE r.kind = 'priceLists'
          AND ((r.created_at >= ? AND r.created_at < ?) OR (r.updated_at >= ? AND r.updated_at < ?))`,
    )
    .all(start, end, start, end) as {
    id: string;
    data: string;
    version: number;
    created_at: string;
    updated_at: string;
    created_by_name: string | null;
    updated_by_name: string | null;
  }[];

  const items: { at: number; item: FeedItem }[] = [];
  for (const r of rows) {
    const list = JSON.parse(r.data) as PriceList;
    const name = list.name.trim() || list.title.trim() || l.unnamed;
    const add = (what: 'created' | 'changed', at: string, by: string | null) =>
      items.push({
        at: Date.parse(at),
        item: {
          id: feedId(r.id, what),
          kind: 'activity',
          time: formatInZone(Date.parse(at), day.tz),
          allDay: false,
          title: clip(fill(l[what], { name }), 160),
          ...(by ? { detail: clip(fill(what === 'created' ? l.createdBy : l.changedBy, { name: by }), 200) } : {}),
          tone: 'neutral',
          url: listUrl(publicUrl, r.id),
        },
      });
    if (r.created_at >= start && r.created_at < end) add('created', r.created_at, r.created_by_name);
    if (r.version > 1 && r.updated_at >= start && r.updated_at < end && r.updated_at !== r.created_at) add('changed', r.updated_at, r.updated_by_name);
  }
  return items
    .sort((a, b) => a.at - b.at || a.item.id.localeCompare(b.item.id))
    .slice(0, MAX_FEED_ITEMS)
    .map((i) => i.item);
}
