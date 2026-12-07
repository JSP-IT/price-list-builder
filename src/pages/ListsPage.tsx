import { useState } from 'react';
import { Copy, FileDown, FileText, FileUp, Plus, Sparkles, Trash2 } from 'lucide-react';
import { CsvImportDialog } from '../components/CsvImportDialog';
import { Confirm } from '../components/Modal';
import { useToast } from '../components/Toasts';
import { newPriceList, rowCount } from '../domain/defaults';
import { LIMITS, type PriceList } from '../domain/types';
import { useI18n } from '../i18n';
import { href, navigate } from '../router';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';
import { loadSampleData } from '../storage/sampleData';
import { exportPdf } from './EditorPage';
import { templateName } from './TemplatesPage';

export function ListsPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const notify = useToast();
  const { mode, canEdit, canAdmin } = useAccess();
  const shared = mode === 'server';
  const [toDelete, setToDelete] = useState<PriceList | null>(null);
  const [draft, setDraft] = useState<PriceList | null>(null);
  const [loading, setLoading] = useState(false);
  const lists = [...data.priceLists].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const full = data.priceLists.length >= LIMITS.priceLists;
  const dateFormat = new Intl.DateTimeFormat(language === 'fi' ? 'fi-FI' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });

  const create = () => {
    const list = newPriceList(data.settings, t('lists.newName'), data.settings.language);
    store.addList(list);
    navigate(`/lists/${list.id}`);
  };

  const samples = async () => {
    setLoading(true);
    try {
      const count = await loadSampleData(store, language, canAdmin);
      notify(t('lists.samplesLoaded', { count }));
    } catch {
      notify(t(shared ? 'common.saveFailedShared' : 'common.saveFailed'), 'error');
    } finally {
      setLoading(false);
    }
  };

  const pdf = async (list: PriceList) => {
    try {
      await exportPdf(list, store);
      notify(t('editor.pdfDone'));
    } catch {
      notify(t('editor.pdfFailed'), 'error');
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('lists.title')}</h1>
          <p className="muted">{t(shared ? 'lists.introShared' : 'lists.intro')}</p>
        </div>
        {canEdit && (
          <div className="button-row">
            <button type="button" className="button" onClick={() => setDraft(newPriceList(data.settings, t('lists.importedName'), data.settings.language))} disabled={full}>
              <FileUp size={16} aria-hidden /> {t('lists.importCsv')}
            </button>
            <button type="button" className="button button-primary" onClick={create} disabled={full}>
              <Plus size={16} aria-hidden /> {t('lists.new')}
            </button>
          </div>
        )}
      </div>

      {lists.length === 0 ? (
        <div className="empty-state">
          <FileText size={44} aria-hidden />
          <h2>{t('lists.emptyTitle')}</h2>
          <p>{t(canEdit ? 'lists.emptyText' : 'lists.emptyTextViewer')}</p>
          {canEdit && (
            <div className="button-row center">
              <button type="button" className="button button-primary" onClick={create}>
                <Plus size={16} aria-hidden /> {t('lists.new')}
              </button>
              <button type="button" className="button" onClick={() => void samples()} disabled={loading}>
                <Sparkles size={16} aria-hidden /> {t('lists.loadSamples')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <ul className="list-grid">
          {lists.map((list) => {
            const categories = list.categories.length;
            return (
              <li key={list.id} className="list-card">
                <a className="list-card-link" href={href(`/lists/${list.id}`)}>
                  <span className="list-card-name">{list.name || t('sort.unnamed')}</span>
                  {list.title && list.title !== list.name && <span className="muted small">{list.title}</span>}
                </a>
                <div className="list-card-meta">
                  <span className="badge">{list.language.toUpperCase()}</span>
                  <span className="badge">{templateName(store.templateFor(list.templateId), t)}</span>
                  <span>{t('lists.counts', { categories, rows: rowCount(list) })}</span>
                </div>
                <div className="list-card-foot">
                  <span className="muted small">{t('lists.updated', { date: dateFormat.format(new Date(list.updatedAt)) })}</span>
                  <div className="list-card-actions">
                    <button type="button" className="icon-button" onClick={() => void pdf(list)} aria-label={t('lists.pdfFor', { name: list.name })} title={t('editor.exportPdf')}>
                      <FileDown size={16} aria-hidden />
                    </button>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          className="icon-button"
                          disabled={full}
                          onClick={() => {
                            store.duplicateList(list.id, t('lists.copyName', { name: list.name }));
                            notify(t('lists.duplicated'));
                          }}
                          aria-label={t('lists.duplicateFor', { name: list.name })}
                          title={t('common.duplicate')}
                        >
                          <Copy size={16} aria-hidden />
                        </button>
                        <button type="button" className="icon-button danger" onClick={() => setToDelete(list)} aria-label={t('lists.deleteFor', { name: list.name })} title={t('common.delete')}>
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {toDelete && (
        <Confirm
          title={t('lists.deleteTitle')}
          message={t(shared ? 'lists.deleteMessageShared' : 'lists.deleteMessage', { name: toDelete.name })}
          confirmLabel={t('common.delete')}
          danger
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            store.deleteList(toDelete.id);
            setToDelete(null);
            notify(t('lists.deleted'));
          }}
        />
      )}
      {draft && (
        <CsvImportDialog
          list={draft}
          settings={data.settings}
          onClose={() => setDraft(null)}
          onImport={(list, count) => {
            store.addList(list);
            setDraft(null);
            notify(t('csv.done', { count }));
            navigate(`/lists/${list.id}`);
          }}
        />
      )}
    </div>
  );
}
