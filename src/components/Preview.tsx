// The live preview: draws the document layout as SVG pages, the same layout the PDF export draws.

import { useDeferredValue, useMemo } from 'react';
import { CSS_FONTS, unsupportedCharacters } from '../document/fonts';
import { layoutDocument, type DocumentInput, type DocumentLayout, type Item } from '../document/layout';
import { useI18n } from '../i18n';
import { logoDataUrl } from '../io/image';

function SvgItem({ item, logo }: { item: Item; logo: string | null }) {
  switch (item.kind) {
    case 'rect':
      return <rect x={item.x} y={item.y} width={item.w} height={item.h} fill={item.color} />;
    case 'line':
      return <line x1={item.x1} y1={item.y1} x2={item.x2} y2={item.y2} stroke={item.color} strokeWidth={item.width} />;
    case 'image':
      return logo ? <image href={logo} x={item.x} y={item.y} width={item.w} height={item.h} preserveAspectRatio="xMidYMid meet" /> : null;
    case 'text':
      return (
        <text
          x={item.x}
          y={item.y}
          fontSize={item.size}
          fontWeight={item.style === 'bold' ? 700 : 400}
          fontStyle={item.style === 'italic' ? 'italic' : 'normal'}
          fill={item.color}
          textAnchor={item.align === 'right' ? 'end' : item.align === 'center' ? 'middle' : 'start'}
          xmlSpace="preserve"
        >
          {item.text}
        </text>
      );
  }
}

export function PreviewPages({ layout, logo, label }: { layout: DocumentLayout; logo: string | null; label: string }) {
  const { t } = useI18n();
  return (
    <div className="preview-pages" role="region" aria-label={label}>
      {layout.pages.map((page, i) => (
        <figure className="preview-page" key={i}>
          <svg viewBox={`0 0 ${page.width} ${page.height}`} fontFamily={CSS_FONTS[layout.font]} role="img" aria-label={t('preview.pageOf', { page: i + 1, pages: layout.pages.length })}>
            <rect width={page.width} height={page.height} fill="#ffffff" />
            {page.items.map((item, j) => (
              <SvgItem key={j} item={item} logo={logo} />
            ))}
          </svg>
          <figcaption>{t('preview.pageOf', { page: i + 1, pages: layout.pages.length })}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/** Lays out and shows a document. Layout runs on a deferred copy of the input, so typing stays responsive. */
export function Preview({ input }: { input: DocumentInput }) {
  const { t } = useI18n();
  const deferred = useDeferredValue(input);
  const layout = useMemo(() => layoutDocument(deferred), [deferred]);
  const logo = useMemo(() => (deferred.company.logo ? logoDataUrl(deferred.company.logo) : null), [deferred.company.logo]);
  const unsupported = useMemo(() => {
    const { list, company } = deferred;
    const texts = [list.title, list.name, list.intro, list.notes, company.name, company.address, company.phone, company.email, company.website, company.businessId];
    for (const c of list.categories) texts.push(c.name, c.description, ...c.rows.flatMap((r) => [r.name, r.description, r.unit]));
    return unsupportedCharacters(texts.join('\n'));
  }, [deferred]);
  return (
    <>
      {unsupported.length > 0 && (
        <p className="notice notice-warning">{t('preview.unsupported', { chars: unsupported.slice(0, 12).join(' ') })}</p>
      )}
      <PreviewPages layout={layout} logo={logo} label={t('preview.title')} />
    </>
  );
}
