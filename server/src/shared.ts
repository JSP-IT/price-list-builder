// The data model and its validation, shared with the web client: the server checks every write exactly as the
// client's backup import checks a backup file. The demo data reuses the client's sample price lists.
export { BUILT_IN_TEMPLATES, DEFAULT_TEMPLATE_ID, defaultSettings, emptyCompany, isBuiltInTemplateId, newCategory, newRow, rowCount } from '../../src/domain/defaults.ts';
export { ID_PATTERN, newId } from '../../src/domain/ids.ts';
export { parseMoney } from '../../src/domain/money.ts';
export { samplePriceLists } from '../../src/domain/samples.ts';
export { LIMITS } from '../../src/domain/types.ts';
export type { AppData, Company, Language, PriceList, Settings, SharedSettings, Template } from '../../src/domain/types.ts';
export {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  backupFileName,
  createBackup,
  isIsoDate,
  parseBackup,
  validateCompany,
  validatePriceList,
  validateSharedSettings,
  validateTemplate,
} from '../../src/io/backup.ts';
