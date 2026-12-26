// The command-line tool's own texts. Problems in a backup or a CSV file are told with the app's texts (src/i18n).
import type { Language } from '../src/domain/types';

const HELP_EN = `Makes the PDF price list from a backup of Price List Builder, without a browser, a network or an account.

Usage:
  node price-list-pdf.mjs --backup <file.json> [options]

Options:
  --backup <file>       Backup of the app (Settings, Export backup). It gives the price list, the company
                        details, the logo, the template and the VAT rates. Required.
  --list <name or id>   The price list to make. Needed when the backup has more than one.
  --show-lists          Lists the price lists of the backup, their ids first, and stops.
  --csv <file>          New rows and prices, as in the app's CSV import. They replace all rows of the list.
  --add-rows            Adds the rows of the CSV file to the rows of the backup instead of replacing them.
  --skip-errors         Leaves out CSV rows with errors. Without it they stop the work and no PDF is made.
  --valid-from <date>   Start of validity on the document, YYYY-MM-DD. "" leaves it out.
  --valid-until <date>  End of validity on the document, YYYY-MM-DD. "" leaves it out.
  --output <file.pdf>   The PDF to write; an earlier one is replaced. Default: the list's name, in this folder.
  --lang <fi|en>        Language of the messages. Default: the app's language in the backup. The language of the
                        document is a setting of the price list.
  --version             Shows the version.
  --help                Shows this help.

Examples:
  node price-list-pdf.mjs --backup price-lists-backup-2026-12-26.json --show-lists
  node price-list-pdf.mjs --backup price-lists-backup-2026-12-26.json --list "Cleaning services 2027"
  node price-list-pdf.mjs --backup backup.json --list "Cleaning services 2027" --csv prices.csv \\
    --valid-from 2027-02-01 --valid-until 2027-02-28 --output cleaning-services.pdf

Exit codes: 0 the PDF was made, 1 a file cannot be used (the reason is on standard error), 2 wrong usage.
The backup and the CSV file are only read, never changed.
`;

const HELP_FI = `Tekee PDF-hinnaston Hinnastotyökalun varmuuskopiosta ilman selainta, verkkoa tai käyttäjätiliä.

Käyttö:
  node price-list-pdf.mjs --backup <tiedosto.json> [valinnat]

Valinnat:
  --backup <tiedosto>   Sovelluksen varmuuskopio (Asetukset, Vie varmuuskopio). Siitä tulevat hinnasto, yrityksen
                        tiedot, logo, mallipohja ja alv-kannat. Pakollinen.
  --list <nimi tai id>  Tehtävä hinnasto. Tarvitaan, kun varmuuskopiossa on useita.
  --show-lists          Luettelee varmuuskopion hinnastot, ensin niiden id:t, ja lopettaa.
  --csv <tiedosto>      Uudet rivit ja hinnat kuten sovelluksen CSV-tuonnissa. Ne korvaavat hinnaston kaikki rivit.
  --add-rows            Lisää CSV-tiedoston rivit varmuuskopion riveihin eikä korvaa niitä.
  --skip-errors         Jättää virheelliset CSV-rivit pois. Ilman tätä ne keskeyttävät työn eikä PDF:ää tehdä.
  --valid-from <pvm>    Voimassaolon alku asiakirjassa, VVVV-KK-PP. "" jättää sen pois.
  --valid-until <pvm>   Voimassaolon loppu asiakirjassa, VVVV-KK-PP. "" jättää sen pois.
  --output <tied.pdf>   Kirjoitettava PDF; aiempi korvataan. Oletus: hinnaston nimi tässä kansiossa.
  --lang <fi|en>        Viestien kieli. Oletus: sovelluksen kieli varmuuskopiossa. Asiakirjan kieli on hinnaston
                        oma asetus.
  --version             Näyttää version.
  --help                Näyttää tämän ohjeen.

Esimerkkejä:
  node price-list-pdf.mjs --backup price-lists-backup-2026-12-26.json --show-lists
  node price-list-pdf.mjs --backup price-lists-backup-2026-12-26.json --list "Siivouspalvelut 2027"
  node price-list-pdf.mjs --backup varmuuskopio.json --list "Siivouspalvelut 2027" --csv hinnat.csv \\
    --valid-from 2027-02-01 --valid-until 2027-02-28 --output siivouspalvelut.pdf

Paluukoodit: 0 PDF tehtiin, 1 tiedostoa ei voi käyttää (syy on virhetulosteessa), 2 väärä käyttö.
Varmuuskopio ja CSV-tiedosto vain luetaan, niitä ei muuteta.
`;

const en = {
  help: HELP_EN,
  seeHelp: 'See --help.',
  unknownOption: 'Unknown option {option}.',
  unexpected: 'Unexpected argument "{value}".',
  needsValue: '{option} needs a value.',
  noValue: '{option} takes no value.',
  needsBackup: 'Give the backup file with --backup.',
  needsCsv: '{option} needs --csv.',
  badLanguage: '--lang must be fi or en.',
  badDate: '{option} must be a date in the form YYYY-MM-DD.',
  outputIsInput: '--output would overwrite the file {file}.',
  chooseList: 'The backup has {count} price lists. Choose one with --list:',
  cannotRead: '{file}: the file cannot be read ({reason}).',
  cannotWrite: '{file}: the file cannot be written ({reason}).',
  damaged: 'the backup is damaged (problem at {path}).',
  noLists: 'the backup has no price lists.',
  listMissing: 'the backup has no price list "{list}". It has:',
  listAmbiguous: 'the backup has several price lists "{list}". Choose one by its id:',
  notMade: 'No PDF was made. Correct the rows, or leave them out with --skip-errors.',
  warning: 'Warning: {text}',
  unsupported: 'the PDF fonts cannot show these characters, and the PDF has "?" instead: {chars}',
  done: '{file}: {list}, {rows} rows.',
  failed: 'The PDF could not be made ({reason}).',
};

const fi: Record<keyof typeof en, string> = {
  help: HELP_FI,
  seeHelp: 'Katso --help.',
  unknownOption: 'Tuntematon valinta {option}.',
  unexpected: 'Ylimääräinen argumentti "{value}".',
  needsValue: 'Valinta {option} tarvitsee arvon.',
  noValue: 'Valinnalle {option} ei anneta arvoa.',
  needsBackup: 'Anna varmuuskopiotiedosto valinnalla --backup.',
  needsCsv: 'Valinta {option} tarvitsee valinnan --csv.',
  badLanguage: 'Valinnan --lang arvo on fi tai en.',
  badDate: 'Valinnan {option} arvo on päivämäärä muodossa VVVV-KK-PP.',
  outputIsInput: '--output kirjoittaisi tiedoston {file} päälle.',
  chooseList: 'Varmuuskopiossa on {count} hinnastoa. Valitse yksi valinnalla --list:',
  cannotRead: '{file}: tiedostoa ei voi lukea ({reason}).',
  cannotWrite: '{file}: tiedostoa ei voi kirjoittaa ({reason}).',
  damaged: 'varmuuskopio on vahingoittunut (virhe kohdassa {path}).',
  noLists: 'varmuuskopiossa ei ole hinnastoja.',
  listMissing: 'varmuuskopiossa ei ole hinnastoa "{list}". Siinä on:',
  listAmbiguous: 'varmuuskopiossa on useita hinnastoja "{list}". Valitse yksi id:n perusteella:',
  notMade: 'PDF:ää ei tehty. Korjaa rivit tai jätä ne pois valinnalla --skip-errors.',
  warning: 'Varoitus: {text}',
  unsupported: 'PDF:n fonteissa ei ole näitä merkkejä, ja PDF:ssä on niiden tilalla "?": {chars}',
  done: '{file}: {list}, {rows} riviä.',
  failed: 'PDF:ää ei voitu tehdä ({reason}).',
};

export type CliMessage = keyof typeof en;
export type CliTranslate = (key: CliMessage, params?: Record<string, string | number>) => string;

export function cliTranslator(language: Language): CliTranslate {
  const messages = language === 'fi' ? fi : en;
  return (key, params = {}) => messages[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
}
