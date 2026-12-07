import { useMemo, useState } from 'react';
import { Copy, Lock, Star, Trash2 } from 'lucide-react';
import { Confirm } from '../components/Modal';
import { Preview } from '../components/Preview';
import { useToast } from '../components/Toasts';
import { newId } from '../domain/ids';
import { sampleCompany, samplePriceLists } from '../domain/samples';
import { FONT_FAMILIES, LIMITS, LOGO_POSITIONS, PAGE_SIZES, TEMPLATE_STYLES, type Template } from '../domain/types';
import { useI18n, type MessageKey, type Translate } from '../i18n';
import { href, navigate } from '../router';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';

/** Built-in templates are named in the language of the application. */
export function templateName(template: Template, t: Translate): string {
  return template.builtIn ? t(`template.builtin.${template.id.replace('builtin-', '')}` as MessageKey) : template.name || t('sort.unnamed');
}

const COLOR = /^#[0-9a-fA-F]{6}$/;

function ColorField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  return (
    <div className="field">
      <span>{label}</span>
      <div className="color-field">
        <input type="color" value={value} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.value)} />
        <input
          value={text}
          disabled={disabled}
          maxLength={7}
          aria-label={`${label} (hex)`}
          aria-invalid={!COLOR.test(text) || undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (COLOR.test(e.target.value)) onChange(e.target.value.toLowerCase());
          }}
        />
      </div>
    </div>
  );
}

export function TemplatesPage({ id }: { id?: string }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const notify = useToast();
  const { canEdit, canAdmin } = useAccess();
  const [previewListId, setPreviewListId] = useState('');
  const [toDelete, setToDelete] = useState<Template | null>(null);
  const templates = store.templates;
  const selected = templates.find((tpl) => tpl.id === id) ?? templates[0]!;
  const builtIn = selected.builtIn;
  const readOnly = builtIn || !canEdit;
  const isDefault = data.settings.defaultTemplateId === selected.id;
  // The default template is a shared setting: in server mode only administrators change it.
  const canDelete = canEdit && !builtIn && (!isDefault || canAdmin);

  const samples = useMemo(() => samplePriceLists(data.settings, language), [data.settings, language]);
  const previewList = data.priceLists.find((l) => l.id === previewListId) ?? data.priceLists[0] ?? samples[0]!;
  const company = data.company.name.trim() ? data.company : { ...sampleCompany(language), logo: data.company.logo };

  const change = (values: Partial<Template>) => store.saveTemplate({ ...selected, ...values });
  const copy = () => {
    const created: Template = { ...selected, id: newId(), builtIn: false, name: t('template.copyName', { name: templateName(selected, t) }) };
    store.saveTemplate(created);
    navigate(`/templates/${created.id}`);
    notify(t('template.created'));
  };
  const usedBy = data.priceLists.filter((l) => l.templateId === selected.id).length;

  const check = (key: 'showDescriptions' | 'showUnits' | 'showVatColumn' | 'stripedRows' | 'showPageNumbers') => (
    <label className="check" key={key}>
      <input type="checkbox" checked={selected[key]} disabled={readOnly} onChange={(e) => change({ [key]: e.target.checked })} />
      {t(`template.${key}`)}
    </label>
  );

  return (
    <div className="templates">
      <nav className="template-list" aria-label={t('template.list')}>
        <h1>{t('nav.templates')}</h1>
        <p className="muted small">{t('template.intro')}</p>
        <ul>
          {templates.map((tpl) => (
            <li key={tpl.id}>
              <a href={href(`/templates/${tpl.id}`)} aria-current={tpl.id === selected.id ? 'page' : undefined}>
                <span className="swatch" style={{ background: tpl.accentColor }} aria-hidden />
                <span className="template-list-name">{templateName(tpl, t)}</span>
                {tpl.builtIn && <Lock size={14} aria-label={t('template.builtIn')} />}
                {data.settings.defaultTemplateId === tpl.id && <Star size={14} aria-label={t('template.default')} />}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="template-editor">
        <div className="page-head">
          <h2>{templateName(selected, t)}</h2>
          <div className="button-row">
            {canAdmin && (
              <button type="button" className="button" onClick={() => store.updateSettings((s) => ({ ...s, defaultTemplateId: selected.id }))} disabled={isDefault}>
                <Star size={16} aria-hidden /> {isDefault ? t('template.isDefault') : t('template.makeDefault')}
              </button>
            )}
            {canEdit && (
              <button type="button" className={`button${builtIn ? ' button-primary' : ''}`} onClick={copy} disabled={data.templates.length >= LIMITS.templates}>
                <Copy size={16} aria-hidden /> {builtIn ? t('template.customize') : t('common.duplicate')}
              </button>
            )}
            {canDelete && (
              <button type="button" className="button button-danger" onClick={() => setToDelete(selected)}>
                <Trash2 size={16} aria-hidden /> {t('common.delete')}
              </button>
            )}
          </div>
        </div>
        {builtIn && <p className="notice">{t('template.readOnly')}</p>}
        {canEdit && !builtIn && !canDelete && <p className="notice">{t('access.defaultTemplateAdminOnly')}</p>}

        <div className="form-grid">
          {!readOnly && (
            <label className="field span-2">
              <span>{t('template.name')}</span>
              <input value={selected.name} maxLength={LIMITS.name} onChange={(e) => change({ name: e.target.value })} />
            </label>
          )}
          <fieldset className="radio-cards span-2" disabled={readOnly}>
            <legend>{t('template.style')}</legend>
            {TEMPLATE_STYLES.map((style) => (
              <label key={style} className={`radio-card${selected.style === style ? ' selected' : ''}`}>
                <input type="radio" name="template-style" checked={selected.style === style} onChange={() => change({ style })} />
                <span className="radio-card-title">{t(`template.style.${style}`)}</span>
                <span className="muted small">{t(`template.style.${style}.help`)}</span>
              </label>
            ))}
          </fieldset>
          <label className="field">
            <span>{t('template.font')}</span>
            <select value={selected.font} disabled={readOnly} onChange={(e) => change({ font: e.target.value as Template['font'] })}>
              {FONT_FAMILIES.map((f) => (
                <option key={f} value={f}>
                  {t(`template.font.${f}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('template.fontSize', { size: selected.fontSize })}</span>
            <input type="range" min={8} max={12} step={1} value={selected.fontSize} disabled={readOnly} onChange={(e) => change({ fontSize: Number(e.target.value) })} />
          </label>
          <ColorField label={t('template.accentColor')} value={selected.accentColor} disabled={readOnly} onChange={(accentColor) => change({ accentColor })} />
          <ColorField label={t('template.textColor')} value={selected.textColor} disabled={readOnly} onChange={(textColor) => change({ textColor })} />
          <label className="field">
            <span>{t('template.pageSize')}</span>
            <select value={selected.pageSize} disabled={readOnly} onChange={(e) => change({ pageSize: e.target.value as Template['pageSize'] })}>
              {PAGE_SIZES.map((p) => (
                <option key={p} value={p}>
                  {t(`pageSize.${p}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('template.logoPosition')}</span>
            <select value={selected.logoPosition} disabled={readOnly} onChange={(e) => change({ logoPosition: e.target.value as Template['logoPosition'] })}>
              {LOGO_POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {t(`template.logo.${p}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="field span-2">
            <span>{t('template.logoHeight', { size: selected.logoHeight })}</span>
            <input type="range" min={24} max={96} step={4} value={selected.logoHeight} disabled={readOnly || selected.logoPosition === 'none'} onChange={(e) => change({ logoHeight: Number(e.target.value) })} />
          </label>
          <fieldset className="checks span-2" disabled={readOnly}>
            <legend>{t('template.show')}</legend>
            {check('showDescriptions')}
            {check('showUnits')}
            {check('showVatColumn')}
            {check('stripedRows')}
            {check('showPageNumbers')}
          </fieldset>
        </div>
      </div>

      <aside className="preview-panel" aria-label={t('preview.title')}>
        <div className="preview-head">
          <label className="inline-field">
            <span>{t('template.previewWith')}</span>
            <select value={previewList.id} onChange={(e) => setPreviewListId(e.target.value)} disabled={data.priceLists.length === 0}>
              {(data.priceLists.length ? data.priceLists : [previewList]).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Preview input={{ list: previewList, template: selected, company, vatRates: data.settings.vatRates }} />
      </aside>

      {toDelete && (
        <Confirm
          title={t('template.deleteTitle')}
          message={usedBy ? t('template.deleteUsed', { name: toDelete.name, count: usedBy }) : t('template.deleteMessage', { name: toDelete.name })}
          confirmLabel={t('common.delete')}
          danger
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            store.deleteTemplate(toDelete.id);
            setToDelete(null);
            navigate('/templates');
            notify(t('template.deleted'));
          }}
        />
      )}
    </div>
  );
}
