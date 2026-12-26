// Makes the PDF price list from a backup and, optionally, a CSV file of new prices. Every rule is the app's own: the
// backup check, the CSV import, the layout and the PDF come from src/. Reads and writes files, and nothing else.
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { unsupportedInDocument } from '../src/document/layout';
import { renderPdf } from '../src/document/pdf';
import { findTemplate, rowCount } from '../src/domain/defaults';
import type { AppData, Language, PriceList } from '../src/domain/types';
import { translator, type MessageKey } from '../src/i18n/translate';
import { BackupError, isIsoDate, parseBackup } from '../src/io/backup';
import { applyImport, CsvFormatError, fileNameFor, importCsv } from '../src/io/csv';
import { readText } from '../src/io/files';
import { cliTranslator, type CliMessage } from './messages';

export const OK = 0;
export const REFUSED = 1;
export const USAGE = 2;

const OPTIONS = {
  backup: { type: 'string' },
  list: { type: 'string' },
  'show-lists': { type: 'boolean' },
  csv: { type: 'string' },
  'add-rows': { type: 'boolean' },
  'skip-errors': { type: 'boolean' },
  'valid-from': { type: 'string' },
  'valid-until': { type: 'string' },
  output: { type: 'string' },
  lang: { type: 'string' },
  version: { type: 'boolean' },
  help: { type: 'boolean' },
} as const;
type Option = keyof typeof OPTIONS;
type Texts = Partial<Record<Exclude<Option, 'show-lists' | 'add-rows' | 'skip-errors' | 'version' | 'help'>, string>>;

export interface Terminal {
  out: (text: string) => void;
  err: (text: string) => void;
  version: string;
  /** Language of the messages until the backup is read: the terminal's. */
  language: Language;
}

/** Ends the run with an exit code and what is told on standard error. */
class Stop extends Error {
  constructor(
    readonly code: number,
    readonly lines: string[],
  ) {
    super(lines.join('\n'));
  }
}

const reasonOf = (e: unknown) => (e as NodeJS.ErrnoException).code ?? (e instanceof Error ? e.message : String(e));
const describe = (lists: PriceList[]) => lists.map((l) => `  ${l.id}  ${l.name}`);

/** Runs the tool with its arguments and gives the exit code. */
export async function run(args: string[], terminal: Terminal): Promise<number> {
  try {
    await work(args, terminal);
    return OK;
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    for (const line of e.lines) terminal.err(`${line}\n`);
    return e.code;
  }
}

async function work(args: string[], terminal: Terminal): Promise<void> {
  const { tokens } = parseArgs({ args, options: OPTIONS, strict: false, allowPositionals: true, tokens: true });
  const options = tokens.filter((x) => x.kind === 'option');

  const languageText = options.findLast((o) => o.name === 'lang')?.value;
  const chosen = languageText === 'fi' || languageText === 'en' ? languageText : null;
  let t = cliTranslator(chosen ?? terminal.language);
  const wrong = (key: CliMessage, params?: Record<string, string | number>) => new Stop(USAGE, [`${t(key, params)} ${t('seeHelp')}`]);

  const texts: Texts = {};
  const flags = new Set<string>();
  for (const token of tokens) {
    if (token.kind === 'positional') throw wrong('unexpected', { value: token.value });
    if (token.kind !== 'option') continue;
    if (!Object.hasOwn(OPTIONS, token.name)) throw wrong('unknownOption', { option: token.rawName });
    if (OPTIONS[token.name as Option].type === 'boolean') {
      if (token.value !== undefined) throw wrong('noValue', { option: token.rawName });
      flags.add(token.name);
    } else {
      // "--csv --add-rows" is a forgotten file name, not a file named "--add-rows".
      if (token.value === undefined || (!token.inlineValue && token.value.startsWith('--'))) throw wrong('needsValue', { option: token.rawName });
      texts[token.name as keyof Texts] = token.value;
    }
  }

  if (flags.has('help')) return terminal.out(t('help'));
  if (flags.has('version')) return terminal.out(`${terminal.version}\n`);
  if (texts.lang !== undefined && !chosen) throw wrong('badLanguage');
  if (!texts.backup) throw wrong('needsBackup');
  for (const flag of ['add-rows', 'skip-errors']) if (flags.has(flag) && !texts.csv) throw wrong('needsCsv', { option: `--${flag}` });
  for (const name of ['valid-from', 'valid-until'] as const) if (texts[name] && !isIsoDate(texts[name])) throw wrong('badDate', { option: `--${name}` });
  if (texts.csv === '' || texts.output === '') throw wrong('needsValue', { option: texts.csv === '' ? '--csv' : '--output' });

  const read = async (file: string): Promise<string> => {
    try {
      return await readText(new Blob([await readFile(file)]));
    } catch (e) {
      throw new Stop(REFUSED, [t('cannotRead', { file, reason: reasonOf(e) })]);
    }
  };

  const backupText = await read(texts.backup);
  let data: AppData;
  try {
    data = await parseBackup(backupText);
  } catch (e) {
    if (!(e instanceof BackupError)) throw e;
    const reason = e.code === 'invalid' ? t('damaged', { path: e.path }) : translator(chosen ?? terminal.language)(`settings.restoreError.${e.code}` as MessageKey);
    throw new Stop(REFUSED, [`${texts.backup}: ${reason}`]);
  }
  const language = chosen ?? data.settings.language;
  const app = translator(language);
  t = cliTranslator(language);
  const refuse = (file: string, text: string, more: string[] = []) => new Stop(REFUSED, [`${file}: ${text}`, ...more]);

  if (flags.has('show-lists')) return terminal.out(data.priceLists.map((l) => `${l.id}  ${l.name}\n`).join(''));

  let list = chooseList();
  if (texts['valid-from'] !== undefined) list = { ...list, validFrom: texts['valid-from'] };
  if (texts['valid-until'] !== undefined) list = { ...list, validUntil: texts['valid-until'] };
  const output = texts.output ?? fileNameFor(list.name, 'pdf');
  for (const file of [texts.backup, texts.csv]) if (file && resolve(file) === resolve(output)) throw wrong('outputIsInput', { file });
  if (texts.csv) list = withRows(list, texts.csv, await read(texts.csv));

  const input = { list, template: findTemplate(data.templates, list.templateId), company: data.company, vatRates: data.settings.vatRates };
  const unsupported = unsupportedInDocument(input);
  if (unsupported.length) terminal.err(`${t('warning', { text: t('unsupported', { chars: unsupported.join(' ') }) })}\n`);
  let pdf: Uint8Array;
  try {
    pdf = await renderPdf(input);
  } catch (e) {
    throw new Stop(REFUSED, [t('failed', { reason: reasonOf(e) })]);
  }
  // Written beside the target first, so that a full disk never leaves half a PDF in the place of the earlier one.
  const partial = `${output}.${process.pid}.tmp`;
  try {
    await writeFile(partial, pdf);
    await rename(partial, output);
  } catch (e) {
    await rm(partial, { force: true }).catch(() => undefined);
    throw new Stop(REFUSED, [t('cannotWrite', { file: output, reason: reasonOf(e) })]);
  }
  terminal.out(`${t('done', { file: output, list: list.name, rows: rowCount(list) })}\n`);

  function chooseList(): PriceList {
    const lists = data.priceLists;
    const wanted = texts.list;
    if (lists.length === 0) throw refuse(texts.backup!, t('noLists'));
    if (wanted === undefined) {
      if (lists.length > 1) throw new Stop(USAGE, [t('chooseList', { count: lists.length }), ...describe(lists)]);
      return lists[0]!;
    }
    const byId = lists.find((l) => l.id === wanted);
    if (byId) return byId;
    const named = lists.filter((l) => l.name.trim().toLowerCase() === wanted.trim().toLowerCase());
    if (named.length === 0) throw refuse(texts.backup!, t('listMissing', { list: wanted }), describe(lists));
    if (named.length > 1) throw refuse(texts.backup!, t('listAmbiguous', { list: wanted }), describe(named));
    return named[0]!;
  }

  /** The app's CSV import: what its dialog shows before the import is told here on standard error. */
  function withRows(target: PriceList, file: string, text: string): PriceList {
    let imported;
    try {
      imported = importCsv(text, { settings: data.settings, priceEntry: target.priceEntry });
    } catch (e) {
      if (e instanceof CsvFormatError) throw refuse(file, app(`csv.error.${e.code}`));
      throw e;
    }
    const problems = imported.errors.map((e) => `${file}: ${app('csv.line', { line: e.line })}: ${app(`csv.row.${e.code}`, { value: e.value ?? '' })}`);
    if (problems.length && !flags.has('skip-errors')) throw new Stop(REFUSED, [...problems, t('notMade')]);
    if (imported.rows.length === 0) throw new Stop(REFUSED, [...problems, `${file}: ${app('csv.nothing')}`]);
    if (imported.ignored.length) terminal.err(`${t('warning', { text: `${file}: ${app('csv.ignored', { columns: imported.ignored.join(', ') })}` })}\n`);
    for (const problem of problems) terminal.err(`${t('warning', { text: problem })}\n`);
    const mode = rowCount(target) > 0 && !flags.has('add-rows') ? 'replace' : 'append';
    const updated = applyImport(target, imported.rows, mode, app('csv.uncategorized'));
    if (!updated) throw refuse(file, app('csv.error.tooManyRows'));
    return updated;
  }
}
