// The command-line tool price-list-pdf.mjs; `npm run build:cli` makes it one file with everything in it.
import { run } from './run';

declare const __APP_VERSION__: string;

const { LC_ALL, LC_MESSAGES, LANG } = process.env;
process.exitCode = await run(process.argv.slice(2), {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  version: __APP_VERSION__,
  language: (LC_ALL || LC_MESSAGES || LANG || '').toLowerCase().startsWith('fi') ? 'fi' : 'en',
});
