import { useState } from 'react';
import { ArrowLeft, FileDown, FileSpreadsheet, FileUp, Plus } from 'lucide-react';
import { CategoryEditor } from '../components/CategoryEditor';
import { CsvImportDialog } from '../components/CsvImportDialog';
import { Confirm } from '../components/Modal';
import { Preview } from '../components/Preview';
import { SortableList } from '../components/Sortable';
import { useToast } from '../components/Toasts';
import { newCategory, rowCount } from '../domain/defaults';
import { convertEntered } from '../domain/money';
import { CURRENCIES, LANGUAGES, LIMITS, PRICE_DISPLAYS, type PriceEntry, type PriceList } from '../domain/types';
import { useI18n } from '../i18n';
import { exportCsv, fileNameFor } from '../io/csv';
import { download } from '../io/files';
import { href } from '../router';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';
import { templateName } from './TemplatesPage';

export function exportPdf(list: PriceList, store: ReturnType<typeof useStore>): Promise<void> {
  const { company, settings } = store.data;
  return import('../document/pdf').then(async ({ renderPdf }) => {
    const bytes = await renderPdf({ list, template: store.templateFor(list.templateId), company, vatRates: settings.vatRates });
    download(bytes, fileNameFor(list.name, 'pdf'), 'application/pdf');
  });
}

export function EditorPage({ id }: { id: string }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const notify = useToast();
  const { canEdit } = useAccess();
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [csvOpen, setCsvOpen] = useState(false);
  const [entryChange, setEntryChange] = useState<PriceEntry | null>(null);
  const [exporting, setExporting] = useState(false);
  const list = data.priceLists.find((l) => l.id === id);

  if (!list) {
    return (
      <div className="page">
        <h1>{t('editor.notFound')}</h1>
        <a className="button" href={href('/')}>
          <ArrowLeft size={16} aria-hidden /> {t('nav.lists')}
        </a>
      </div>
    );
  }

  const update = (change: Partial<PriceList> | ((l: PriceList) => PriceList)) =>
    store.updateList(id, typeof change === 'function' ? change : (l) => ({ ...l, ...change }));
  const template = store.templateFor(list.templateId);
  const rows = rowCount(list);
  const rateOf = (vatRateId: string) => data.settings.vatRates.find((r) => r.id === vatRateId)?.basisPoints ?? 0;

  const onExportPdf = async () => {
    setExporting(true);
    try {
      await exportPdf(list, store);
      notify(t('editor.pdfDone'));
    } catch {
      notify(t('editor.pdfFailed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const onExportCsv = () => {
    download(exportCsv(list, data.settings, language), fileNameFor(list.name, 'csv'), 'text/csv;charset=utf-8');
    notify(t('editor.csvDone'));
  };

  const changeEntry = (entry: PriceEntry) =>
    update((l) => ({
      ...l,
      priceEntry: entry,
      categories: l.categories.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r, price: convertEntered(r.price, l.priceEntry, entry, rateOf(r.vatRateId)) })) })),
    }));

  const addCategory = () => {
    const category = newCategory();
    update((l) => ({ ...l, categories: [...l.categories, category] }));
    requestAnimationFrame(() => document.getElementById(`category-${category.id}-name`)?.focus());
  };

  return (
    <div className="editor">
      <div className="editor-bar">
        <a className="icon-button" href={href('/')} aria-label={t('editor.back')} title={t('editor.back')}>
          <ArrowLeft size={20} aria-hidden />
        </a>
        <label htmlFor="list-name" className="visually-hidden">
          {t('list.name')}
        </label>
        <input id="list-name" className="list-name" value={list.name} maxLength={LIMITS.name} readOnly={!canEdit} onChange={(e) => update({ name: e.target.value })} />
        <div className="editor-actions">
          {canEdit && (
            <button type="button" className="button" onClick={() => setCsvOpen(true)}>
              <FileUp size={16} aria-hidden /> <span className="label">{t('editor.importCsv')}</span>
            </button>
          )}
          <button type="button" className="button" onClick={onExportCsv} disabled={rows === 0}>
            <FileSpreadsheet size={16} aria-hidden /> <span className="label">{t('editor.exportCsv')}</span>
          </button>
          <button type="button" className="button button-primary" onClick={() => void onExportPdf()} disabled={exporting}>
            <FileDown size={16} aria-hidden /> {exporting ? t('editor.exporting') : t('editor.exportPdf')}
          </button>
        </div>
      </div>

      <div className="view-switch" role="tablist" aria-label={t('editor.view')}>
        <button type="button" role="tab" aria-selected={view === 'edit'} onClick={() => setView('edit')}>
          {t('editor.edit')}
        </button>
        <button type="button" role="tab" aria-selected={view === 'preview'} onClick={() => setView('preview')}>
          {t('editor.preview')}
        </button>
      </div>

      <div className={`editor-columns show-${view}`}>
        <div className="editor-panel">
          {/* Viewers see every field, but cannot change them. */}
          <fieldset className="editor-fields" disabled={!canEdit}>
            <details className="card" open>
              <summary>{t('editor.document')}</summary>
              <div className="form-grid">
                <label className="field span-2">
                  <span>{t('list.title')}</span>
                  <input value={list.title} maxLength={LIMITS.title} onChange={(e) => update({ title: e.target.value })} />
                </label>
                <label className="field span-2">
                  <span>{t('list.intro')}</span>
                  <textarea rows={2} value={list.intro} maxLength={LIMITS.intro} onChange={(e) => update({ intro: e.target.value })} />
                </label>
                <label className="field">
                  <span>{t('list.validFrom')}</span>
                  <input type="date" value={list.validFrom} onChange={(e) => update({ validFrom: e.target.value })} />
                </label>
                <label className="field">
                  <span>{t('list.validUntil')}</span>
                  <input type="date" value={list.validUntil} min={list.validFrom || undefined} onChange={(e) => update({ validUntil: e.target.value })} />
                </label>
                <label className="field span-2">
                  <span>{t('list.notes')}</span>
                  <textarea rows={2} value={list.notes} maxLength={LIMITS.notes} placeholder={t('list.notesPlaceholder')} onChange={(e) => update({ notes: e.target.value })} />
                </label>
              </div>
            </details>

            <details className="card" open>
              <summary>{t('editor.format')}</summary>
              <div className="form-grid">
                <label className="field">
                  <span>{t('list.template')}</span>
                  <select value={list.templateId} onChange={(e) => update({ templateId: e.target.value })}>
                    {store.templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {templateName(tpl, t)}
                      </option>
                    ))}
                  </select>
                  <a className="small" href={href(`/templates/${list.templateId}`)}>
                    {t('list.editTemplates')}
                  </a>
                </label>
                <label className="field">
                  <span>{t('list.language')}</span>
                  <select value={list.language} onChange={(e) => update({ language: e.target.value as PriceList['language'] })}>
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {t(`language.${l}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>{t('list.currency')}</span>
                  <select value={list.currency} onChange={(e) => update({ currency: e.target.value as PriceList['currency'] })}>
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>{t('list.priceDisplay')}</span>
                  <select value={list.priceDisplay} onChange={(e) => update({ priceDisplay: e.target.value as PriceList['priceDisplay'] })}>
                    {PRICE_DISPLAYS.map((d) => (
                      <option key={d} value={d}>
                        {t(`priceDisplay.${d}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <fieldset className="radio-group span-2">
                  <legend>{t('list.priceEntry')}</legend>
                  {(['gross', 'net'] as const).map((entry) => (
                    <label className="check" key={entry}>
                      <input type="radio" name="price-entry" checked={list.priceEntry === entry} onChange={() => (rows ? setEntryChange(entry) : changeEntry(entry))} />
                      {t(`priceEntry.${entry}`)}
                    </label>
                  ))}
                </fieldset>
              </div>
            </details>

            <h2 className="section-title">
              {t('editor.categories')} <span className="muted small">{t('editor.rowTotal', { count: rows })}</span>
            </h2>
            {list.categories.length === 0 && <p className="empty-hint">{t('editor.empty')}</p>}
            <div className="categories">
              <SortableList items={list.categories} onReorder={(categories) => update({ categories })} describe={(c) => c.name}>
                {(category) => (
                  <CategoryEditor
                    category={category}
                    list={list}
                    settings={data.settings}
                    canAddRows={rows < LIMITS.rowsPerList}
                    onChange={(changed) => update((l) => ({ ...l, categories: l.categories.map((c) => (c.id === changed.id ? changed : c)) }))}
                    onDelete={() => update((l) => ({ ...l, categories: l.categories.filter((c) => c.id !== category.id) }))}
                  />
                )}
              </SortableList>
            </div>
            {canEdit && (
              <div className="button-row">
                <button type="button" className="button" onClick={addCategory} disabled={list.categories.length >= LIMITS.categories}>
                  <Plus size={16} aria-hidden /> {t('category.add')}
                </button>
                <button type="button" className="button button-ghost" onClick={() => setCsvOpen(true)}>
                  <FileUp size={16} aria-hidden /> {t('editor.importCsv')}
                </button>
              </div>
            )}
          </fieldset>
        </div>

        <aside className="preview-panel" aria-label={t('preview.title')}>
          <div className="preview-head">
            <span>{t('preview.title')}</span>
            <span className="muted small">
              {templateName(template, t)} · {t(`pageSize.${template.pageSize}`)}
            </span>
          </div>
          <Preview input={{ list, template, company: data.company, vatRates: data.settings.vatRates }} />
        </aside>
      </div>

      {csvOpen && (
        <CsvImportDialog
          list={list}
          settings={data.settings}
          onClose={() => setCsvOpen(false)}
          onImport={(updated, count) => {
            update(updated);
            setCsvOpen(false);
            notify(t('csv.done', { count }));
          }}
        />
      )}
      {entryChange && (
        <Confirm
          title={t('list.entryChangeTitle')}
          message={t(entryChange === 'gross' ? 'list.entryChangeToGross' : 'list.entryChangeToNet')}
          confirmLabel={t('list.entryChangeConfirm')}
          onConfirm={() => {
            changeEntry(entryChange);
            setEntryChange(null);
          }}
          onCancel={() => setEntryChange(null)}
        />
      )}
    </div>
  );
}

