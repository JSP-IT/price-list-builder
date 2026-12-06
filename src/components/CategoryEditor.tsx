import { useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react';
import { newId } from '../domain/ids';
import { newRow } from '../domain/defaults';
import { formatMoney, formatVat, pricesOf } from '../domain/money';
import { LIMITS, type Category, type PriceList, type Row, type Settings } from '../domain/types';
import { useI18n } from '../i18n';
import { Confirm } from './Modal';
import { MoneyInput } from './MoneyInput';
import { DragHandle, SortableList } from './Sortable';

interface RowEditorProps {
  row: Row;
  list: PriceList;
  settings: Settings;
  onChange: (row: Row) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

function RowEditor({ row, list, settings, onChange, onDuplicate, onDelete }: RowEditorProps) {
  const { t, language } = useI18n();
  const rate = settings.vatRates.find((r) => r.id === row.vatRateId);
  const prices = pricesOf(row.price, list.priceEntry, rate?.basisPoints ?? 0);
  const other = list.priceEntry === 'gross' ? prices.net : prices.gross;
  const id = `row-${row.id}`;
  const set = <K extends keyof Row>(key: K, value: Row[K]) => onChange({ ...row, [key]: value });
  return (
    <div className="row-editor" data-testid="row-editor">
      <DragHandle label={t('row.drag', { name: row.name || t('sort.unnamed') })} />
      <div className="row-fields">
        <div className="row-main">
          <input
            id={`${id}-name`}
            className="row-name"
            value={row.name}
            maxLength={LIMITS.name}
            placeholder={t('row.namePlaceholder')}
            aria-label={t('row.name')}
            onChange={(e) => set('name', e.target.value)}
          />
          <input
            id={`${id}-unit`}
            className="row-unit"
            value={row.unit}
            maxLength={LIMITS.unit}
            placeholder={t('row.unitPlaceholder')}
            aria-label={t('row.unit')}
            onChange={(e) => set('unit', e.target.value)}
          />
          <div className="row-price">
            <MoneyInput
              id={`${id}-price`}
              cents={row.price}
              onChange={(cents) => set('price', cents)}
              label={list.priceEntry === 'gross' ? t('row.priceGross') : t('row.priceNet')}
              describedBy={`${id}-other`}
            />
          </div>
          <select id={`${id}-vat`} className="row-vat" value={row.vatRateId} aria-label={t('row.vat')} onChange={(e) => set('vatRateId', e.target.value)}>
            {settings.vatRates.map((r) => (
              <option key={r.id} value={r.id}>
                {formatVat(r.basisPoints, language)}
              </option>
            ))}
          </select>
        </div>
        <textarea
          id={`${id}-description`}
          className="row-description"
          rows={1}
          value={row.description}
          maxLength={LIMITS.description}
          placeholder={t('row.descriptionPlaceholder')}
          aria-label={t('row.description')}
          onChange={(e) => set('description', e.target.value)}
        />
        <div className="row-meta">
          <label className="check">
            <input type="checkbox" checked={row.fromPrice} onChange={(e) => set('fromPrice', e.target.checked)} />
            {t('row.fromPrice')}
          </label>
          <span id={`${id}-other`} className="muted">
            {t(list.priceEntry === 'gross' ? 'row.netIs' : 'row.grossIs', { amount: formatMoney(other, list.currency, language) })}
          </span>
        </div>
      </div>
      <div className="row-actions">
        <button type="button" className="icon-button" onClick={onDuplicate} aria-label={t('row.duplicate', { name: row.name || t('sort.unnamed') })} title={t('common.duplicate')}>
          <Copy size={16} aria-hidden />
        </button>
        <button type="button" className="icon-button danger" onClick={onDelete} aria-label={t('row.delete', { name: row.name || t('sort.unnamed') })} title={t('common.delete')}>
          <Trash2 size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}

interface CategoryEditorProps {
  category: Category;
  list: PriceList;
  settings: Settings;
  canAddRows: boolean;
  onChange: (category: Category) => void;
  onDelete: () => void;
}

export function CategoryEditor({ category, list, settings, canAddRows, onChange, onDelete }: CategoryEditorProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const id = `category-${category.id}`;
  const setRows = (rows: Row[]) => onChange({ ...category, rows });
  const addRow = () => {
    const row = newRow(settings);
    setRows([...category.rows, row]);
    requestAnimationFrame(() => document.getElementById(`row-${row.id}-name`)?.focus());
  };

  return (
    <section className="category-card" aria-labelledby={`${id}-label`}>
      <div className="category-head">
        <DragHandle label={t('category.drag', { name: category.name || t('sort.unnamed') })} />
        <button type="button" className="icon-button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={`${id}-body`} aria-label={open ? t('category.collapse') : t('category.expand')}>
          {open ? <ChevronDown size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
        </button>
        <label id={`${id}-label`} htmlFor={`${id}-name`} className="visually-hidden">
          {t('category.name')}
        </label>
        <input
          id={`${id}-name`}
          className="category-name"
          value={category.name}
          maxLength={LIMITS.name}
          placeholder={t('category.namePlaceholder')}
          onChange={(e) => onChange({ ...category, name: e.target.value })}
        />
        <span className="badge">{t('category.rowCount', { count: category.rows.length })}</span>
        <button type="button" className="icon-button danger" onClick={() => (category.rows.length ? setConfirmDelete(true) : onDelete())} aria-label={t('category.delete', { name: category.name || t('sort.unnamed') })} title={t('common.delete')}>
          <Trash2 size={16} aria-hidden />
        </button>
      </div>
      {open && (
        <div id={`${id}-body`} className="category-body">
          <textarea
            className="category-description"
            rows={1}
            value={category.description}
            maxLength={LIMITS.description}
            placeholder={t('category.descriptionPlaceholder')}
            aria-label={t('category.description')}
            onChange={(e) => onChange({ ...category, description: e.target.value })}
          />
          {category.rows.length > 0 && (
            <div className="rows">
              <SortableList items={category.rows} onReorder={setRows} describe={(r) => r.name}>
                {(row, index) => (
                  <RowEditor
                    row={row}
                    list={list}
                    settings={settings}
                    onChange={(changed) => setRows(category.rows.map((r) => (r.id === changed.id ? changed : r)))}
                    onDuplicate={() => {
                      const rows = [...category.rows];
                      rows.splice(index + 1, 0, { ...row, id: newId() });
                      setRows(rows);
                    }}
                    onDelete={() => setRows(category.rows.filter((r) => r.id !== row.id))}
                  />
                )}
              </SortableList>
            </div>
          )}
          <button type="button" className="button button-small" onClick={addRow} disabled={!canAddRows}>
            <Plus size={16} aria-hidden /> {t('row.add')}
          </button>
        </div>
      )}
      {confirmDelete && (
        <Confirm
          title={t('category.deleteTitle')}
          message={t('category.deleteMessage', { name: category.name || t('sort.unnamed'), count: category.rows.length })}
          confirmLabel={t('common.delete')}
          danger
          onConfirm={() => {
            setConfirmDelete(false);
            onDelete();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </section>
  );
}
