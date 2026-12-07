import { useMemo, useState, type DragEvent } from 'react';
import { ImageUp, Trash2 } from 'lucide-react';
import { Preview } from '../components/Preview';
import { useToast } from '../components/Toasts';
import { samplePriceLists } from '../domain/samples';
import { LIMITS, type Company } from '../domain/types';
import { useI18n, type MessageKey } from '../i18n';
import { readBytes } from '../io/files';
import { ImageValidationError, logoDataUrl, validateLogo } from '../io/image';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';

type TextKey = Exclude<keyof Company, 'logo' | 'address'>;

export function CompanyPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const notify = useToast();
  // In server mode the company details are shared: only administrators change them.
  const { canAdmin } = useAccess();
  const [logoError, setLogoError] = useState('');
  const [dragging, setDragging] = useState(false);
  const company = data.company;
  const set = (values: Partial<Company>) => store.updateCompany((c) => ({ ...c, ...values }));
  const samples = useMemo(() => samplePriceLists(data.settings, language), [data.settings, language]);
  const previewList = data.priceLists[0] ?? samples[0]!;

  const upload = async (file: File | undefined) => {
    setLogoError('');
    if (!file) return;
    try {
      const logo = await validateLogo(await readBytes(file));
      set({ logo });
      notify(t('company.logoSaved'));
    } catch (e) {
      setLogoError(t(`company.logoError.${e instanceof ImageValidationError ? e.code : 'corrupt'}` as MessageKey));
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void upload(e.dataTransfer.files[0]);
  };

  const text = (key: TextKey, type = 'text', autoComplete?: string) => (
    <label className="field">
      <span>{t(`company.${key}`)}</span>
      <input type={type} value={company[key]} maxLength={LIMITS.companyField} autoComplete={autoComplete} onChange={(e) => set({ [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="split-page">
      <div className="page">
        <h1>{t('company.title')}</h1>
        <p className="muted">{t('company.intro')}</p>
        {!canAdmin && <p className="notice">{t('access.companyAdminOnly')}</p>}
        <fieldset className="card" disabled={!canAdmin}>
          <div className="form-grid">
            <div className="span-2">{text('name', 'text', 'organization')}</div>
            {text('businessId')}
            {text('phone', 'tel', 'tel')}
            <label className="field span-2">
              <span>{t('company.address')}</span>
              <textarea rows={3} value={company.address} maxLength={LIMITS.address} autoComplete="street-address" onChange={(e) => set({ address: e.target.value })} />
            </label>
            {text('email', 'email', 'email')}
            {text('website', 'text', 'url')}
          </div>
        </fieldset>

        <div className="card">
          <h2>{t('company.logo')}</h2>
          <p className="muted small">{t('company.logoHelp')}</p>
          <div className="logo-row">
            {company.logo ? (
              <img className="logo-preview" src={logoDataUrl(company.logo)} alt={t('company.logoAlt')} />
            ) : (
              <div className="logo-preview empty">{t('company.noLogo')}</div>
            )}
            {canAdmin && (
              <div className="logo-actions">
                <label
                  className={`file-drop${dragging ? ' dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                >
                  <ImageUp size={22} aria-hidden />
                  <span>{company.logo ? t('company.logoReplace') : t('company.logoChoose')}</span>
                  <input type="file" accept="image/png,image/jpeg" className="visually-hidden" onChange={(e) => void upload(e.target.files?.[0])} data-testid="logo-file" />
                </label>
                {company.logo && (
                  <button type="button" className="button button-ghost" onClick={() => set({ logo: null })}>
                    <Trash2 size={16} aria-hidden /> {t('company.logoRemove')}
                  </button>
                )}
              </div>
            )}
          </div>
          {logoError && (
            <p className="notice notice-error" role="alert">
              {logoError}
            </p>
          )}
        </div>
      </div>
      <aside className="preview-panel" aria-label={t('preview.title')}>
        <div className="preview-head">
          <span>{t('preview.title')}</span>
          <span className="muted small">{previewList.name}</span>
        </div>
        <Preview input={{ list: previewList, template: store.templateFor(previewList.templateId), company, vatRates: data.settings.vatRates }} />
      </aside>
    </div>
  );
}
