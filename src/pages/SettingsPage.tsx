import { useRef, useState } from 'react';
import { DatabaseBackup, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { Confirm } from '../components/Modal';
import { useToast } from '../components/Toasts';
import { initialData } from '../domain/defaults';
import { newId } from '../domain/ids';
import { formatVat, parseVatPercent } from '../domain/money';
import { CURRENCIES, LANGUAGES, LIMITS, type AppData, type Language, type VatRate } from '../domain/types';
import { useI18n, type MessageKey } from '../i18n';
import { BackupError, backupFileName, createBackup, parseBackup } from '../io/backup';
import { download, readText } from '../io/files';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';
import { RemoteDatabase } from '../storage/remote';
import { loadSampleData } from '../storage/sampleData';
import { templateName } from './TemplatesPage';

function VatRateRow({ rate, isDefault, used, onChange, onDefault, onDelete }: { rate: VatRate; isDefault: boolean; used: boolean; onChange: (r: VatRate) => void; onDefault: () => void; onDelete: () => void }) {
  const { t, language } = useI18n();
  const [text, setText] = useState(() => formatVat(rate.basisPoints, language).replace(/[\s\u00a0]*%$/, ''));
  const invalid = parseVatPercent(text) === null;
  return (
    <tr>
      <td>
        <input
          className="vat-input"
          inputMode="decimal"
          value={text}
          aria-label={t('settings.vatPercent')}
          aria-invalid={invalid || undefined}
          disabled={used}
          title={used ? t('settings.vatUsed') : undefined}
          onChange={(e) => {
            setText(e.target.value);
            const bp = parseVatPercent(e.target.value);
            if (bp !== null) onChange({ ...rate, basisPoints: bp });
          }}
        />{' '}
        %
      </td>
      <td>
        <input value={rate.label} maxLength={LIMITS.name} aria-label={t('settings.vatLabel')} onChange={(e) => onChange({ ...rate, label: e.target.value })} />
      </td>
      <td className="center">
        <input type="radio" name="default-vat" checked={isDefault} onChange={onDefault} aria-label={t('settings.vatDefaultFor', { rate: formatVat(rate.basisPoints, language) })} />
      </td>
      <td className="center">
        <button type="button" className="icon-button danger" onClick={onDelete} disabled={used || isDefault} aria-label={t('settings.vatDelete', { rate: formatVat(rate.basisPoints, language) })} title={used ? t('settings.vatUsed') : t('common.delete')}>
          <Trash2 size={16} aria-hidden />
        </button>
      </td>
    </tr>
  );
}

export function SettingsPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const notify = useToast();
  const { mode, canEdit, canAdmin } = useAccess();
  // In server mode the data is shared by the organisation; the language stays personal.
  const shared = mode === 'server';
  const saveFailed = t(shared ? 'common.saveFailedShared' : 'common.saveFailed');
  const { settings } = data;
  const [pendingRestore, setPendingRestore] = useState<AppData | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const setRates = (vatRates: VatRate[]) => store.updateSettings((s) => ({ ...s, vatRates }));
  const duplicateRate = (bp: number, id: string) => settings.vatRates.some((r) => r.basisPoints === bp && r.id !== id);

  const exportBackup = async () => {
    await store.flush();
    try {
      // In server mode, the server's copy of everything that is shared.
      const text = store.storage instanceof RemoteDatabase ? await store.storage.backupText() : JSON.stringify(createBackup(store.data), null, 2);
      download(text, backupFileName(), 'application/json');
      notify(t('settings.backupDone'));
    } catch {
      notify(saveFailed, 'error');
    }
  };

  const chooseRestore = async (file: File | undefined) => {
    setRestoreError('');
    if (!file) return;
    try {
      setPendingRestore(await parseBackup(await readText(file)));
    } catch (e) {
      const code = e instanceof BackupError ? e.code : 'invalid';
      setRestoreError(t(`settings.restoreError.${code}` as MessageKey, { path: e instanceof BackupError ? e.path : '' }));
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <div className="page narrow-page">
      <h1>{t('settings.title')}</h1>
      {!canAdmin && <p className="notice">{t('access.adminOnly')}</p>}

      <section className="card">
        <h2>{t('settings.general')}</h2>
        <div className="form-grid">
          <label className="field">
            <span>{t('settings.language')}</span>
            <select value={settings.language} onChange={(e) => store.updateSettings((s) => ({ ...s, language: e.target.value as Language }))}>
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {t(`language.${l}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('settings.currency')}</span>
            <select value={settings.defaultCurrency} disabled={!canAdmin} onChange={(e) => store.updateSettings((s) => ({ ...s, defaultCurrency: e.target.value as typeof s.defaultCurrency }))}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="field span-2">
            <span>{t('settings.defaultTemplate')}</span>
            <select value={settings.defaultTemplateId} disabled={!canAdmin} onChange={(e) => store.updateSettings((s) => ({ ...s, defaultTemplateId: e.target.value }))}>
              {store.templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {templateName(tpl, t)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="card">
        <h2>{t('settings.vatRates')}</h2>
        <p className="muted small">{t('settings.vatHelp')}</p>
        <fieldset disabled={!canAdmin}>
          <div className="vat-table-wrap">
            <table className="vat-table">
              <thead>
                <tr>
                  <th scope="col">{t('settings.vatPercent')}</th>
                  <th scope="col">{t('settings.vatLabel')}</th>
                  <th scope="col" className="center">
                    {t('settings.vatDefault')}
                  </th>
                  <th scope="col" className="center">
                    <span className="visually-hidden">{t('common.delete')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {settings.vatRates.map((rate) => (
                  <VatRateRow
                    key={rate.id}
                    rate={rate}
                    isDefault={settings.defaultVatRateId === rate.id}
                    used={store.isVatRateUsed(rate.id)}
                    onChange={(changed) => {
                      if (duplicateRate(changed.basisPoints, changed.id)) return;
                      setRates(settings.vatRates.map((r) => (r.id === changed.id ? changed : r)));
                    }}
                    onDefault={() => store.updateSettings((s) => ({ ...s, defaultVatRateId: rate.id }))}
                    onDelete={() => setRates(settings.vatRates.filter((r) => r.id !== rate.id))}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className="button button-small"
            disabled={settings.vatRates.length >= LIMITS.vatRates}
            onClick={() => {
              let bp = 0;
              while (duplicateRate(bp, '')) bp += 100;
              setRates([...settings.vatRates, { id: newId(), basisPoints: bp, label: '' }]);
            }}
          >
            <Plus size={16} aria-hidden /> {t('settings.vatAdd')}
          </button>
        </fieldset>
      </section>

      <section className="card">
        <h2>{t('settings.backup')}</h2>
        <p className="muted small">{t(shared ? 'settings.storageInfoShared' : 'settings.storageInfo')}</p>
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => void exportBackup()}>
            <DatabaseBackup size={16} aria-hidden /> {t('settings.backupExport')}
          </button>
          {canAdmin && (
            <label className="button">
              <Upload size={16} aria-hidden /> {t(shared ? 'settings.restoreShared' : 'settings.restore')}
              <input ref={fileInput} type="file" accept=".json,application/json" className="visually-hidden" onChange={(e) => void chooseRestore(e.target.files?.[0])} data-testid="backup-file" />
            </label>
          )}
        </div>
        {restoreError && (
          <p className="notice notice-error" role="alert">
            {restoreError}
          </p>
        )}
      </section>

      {canEdit && (
        <section className="card">
          <h2>{t('settings.samples')}</h2>
          <p className="muted small">{t('settings.samplesHelp')}</p>
          <button
            type="button"
            className="button"
            disabled={data.priceLists.length + 3 > LIMITS.priceLists}
            onClick={() =>
              void loadSampleData(store, language, canAdmin).then(
                (count) => notify(t('lists.samplesLoaded', { count })),
                () => notify(saveFailed, 'error'),
              )
            }
          >
            <Sparkles size={16} aria-hidden /> {t('lists.loadSamples')}
          </button>
        </section>
      )}

      {canAdmin && (
        <section className="card danger-zone">
          <h2>{t('settings.clear')}</h2>
          <p className="muted small">{t(shared ? 'settings.clearHelpShared' : 'settings.clearHelp')}</p>
          <button type="button" className="button button-danger" onClick={() => setConfirmClear(true)}>
            <Trash2 size={16} aria-hidden /> {t('settings.clearButton')}
          </button>
        </section>
      )}

      {pendingRestore && (
        <Confirm
          title={t('settings.restoreTitle')}
          message={t(shared ? 'settings.restoreMessageShared' : 'settings.restoreMessage', { lists: pendingRestore.priceLists.length, templates: pendingRestore.templates.length })}
          confirmLabel={t('settings.restoreConfirm')}
          danger
          onCancel={() => setPendingRestore(null)}
          onConfirm={() => {
            const restored = pendingRestore;
            setPendingRestore(null);
            store.replaceAll(restored).then(
              () => notify(t('settings.restoreDone')),
              () => notify(saveFailed, 'error'),
            );
          }}
        />
      )}
      {confirmClear && (
        <Confirm
          title={t('settings.clearTitle')}
          message={t(shared ? 'settings.clearMessageShared' : 'settings.clearMessage')}
          confirmLabel={t('settings.clearButton')}
          danger
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setConfirmClear(false);
            store.replaceAll(initialData(settings.language)).then(
              () => notify(t('settings.cleared')),
              () => notify(saveFailed, 'error'),
            );
          }}
        />
      )}
    </div>
  );
}
