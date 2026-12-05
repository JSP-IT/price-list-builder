import { useState } from 'react';
import { FileUp } from 'lucide-react';
import type { PriceList, Settings } from '../domain/types';
import { useI18n, type MessageKey } from '../i18n';
import { CsvFormatError, applyImport, importCsv, type CsvImport, type ImportMode } from '../io/csv';
import { readText } from '../io/files';
import { Modal } from './Modal';

interface Props {
  list: PriceList;
  settings: Settings;
  onImport: (list: PriceList, count: number) => void;
  onClose: () => void;
}

const MAX_SHOWN_ERRORS = 50;

/** Reads a CSV file, shows what will be imported and what was skipped, and imports only when the user confirms. */
export function CsvImportDialog({ list, settings, onImport, onClose }: Props) {
  const { t } = useI18n();
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<CsvImport | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<ImportMode>('append');
  const hasRows = list.categories.some((c) => c.rows.length > 0);

  const read = async (file: File | undefined) => {
    setResult(null);
    setError('');
    if (!file) return;
    setFileName(file.name);
    try {
      setResult(importCsv(await readText(file), { settings, priceEntry: list.priceEntry }));
    } catch (e) {
      setError(e instanceof CsvFormatError ? t(`csv.error.${e.code}` as MessageKey) : t('csv.error.unreadable'));
    }
  };

  const categories = result ? new Set(result.rows.map((r) => r.category.toLowerCase())).size : 0;
  const submit = () => {
    if (!result) return;
    const updated = applyImport(list, result.rows, hasRows ? mode : 'append', t('csv.uncategorized'));
    if (!updated) {
      setError(t('csv.error.tooManyRows'));
      return;
    }
    onImport(updated, result.rows.length);
  };

  return (
    <Modal
      title={t('csv.title')}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="button button-primary" onClick={submit} disabled={!result || result.rows.length === 0}>
            {result ? t('csv.importCount', { count: result.rows.length }) : t('csv.import')}
          </button>
        </>
      }
    >
      <p>{t('csv.help')}</p>
      <p className="muted small">{t('csv.columns')}</p>
      <label className="file-drop">
        <FileUp size={22} aria-hidden />
        <span>{fileName || t('csv.choose')}</span>
        <input type="file" accept=".csv,.txt,text/csv,text/plain" className="visually-hidden" onChange={(e) => void read(e.target.files?.[0])} data-testid="csv-file" />
      </label>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="csv-result" aria-live="polite">
          <p className={result.rows.length ? 'notice notice-success' : 'notice notice-error'}>
            {result.rows.length ? t('csv.ready', { count: result.rows.length, categories }) : t('csv.nothing')}
          </p>
          {result.ignored.length > 0 && <p className="muted small">{t('csv.ignored', { columns: result.ignored.join(', ') })}</p>}
          {result.errors.length > 0 && (
            <>
              <p className="notice notice-warning">{t('csv.skipped', { count: new Set(result.errors.map((e) => e.line)).size })}</p>
              <ul className="error-list">
                {result.errors.slice(0, MAX_SHOWN_ERRORS).map((e, i) => (
                  <li key={i}>
                    {t('csv.line', { line: e.line })}: {t(`csv.row.${e.code}` as MessageKey, { value: e.value ?? '' })}
                  </li>
                ))}
              </ul>
              {result.errors.length > MAX_SHOWN_ERRORS && <p className="muted small">{t('csv.moreErrors', { count: result.errors.length - MAX_SHOWN_ERRORS })}</p>}
            </>
          )}
          {hasRows && result.rows.length > 0 && (
            <fieldset className="radio-group">
              <legend>{t('csv.mode')}</legend>
              <label className="check">
                <input type="radio" name="csv-mode" checked={mode === 'append'} onChange={() => setMode('append')} />
                {t('csv.append')}
              </label>
              <label className="check">
                <input type="radio" name="csv-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                {t('csv.replace')}
              </label>
            </fieldset>
          )}
        </div>
      )}
    </Modal>
  );
}
