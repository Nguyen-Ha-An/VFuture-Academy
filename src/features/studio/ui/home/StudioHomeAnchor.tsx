'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { CanvasDataTable, CanvasLink } from '@/features/canvas/ui';
import type { StudioTask } from '@/features/studio/home-data';

type Props = {
  category: 'drafts' | 'changes' | 'waiting';
  rows: StudioTask[];
  href: string;
};

export function StudioHomeAnchor({ category, rows, href }: Props) {
  const t = useTranslations('staffUi.studio.home');
  const types = useTranslations('cmsAdmin.types');
  const format = useFormatter();
  const title = t(`${category}.title`);
  return (
    <section className="min-w-0" aria-labelledby={`studio-${category}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
        <h2 id={`studio-${category}`} className="text-base font-semibold">{title}</h2>
        <CanvasLink href={href}>{t(`${category}.all`)}</CanvasLink>
      </div>
      {rows.length ? (
        <CanvasDataTable
          caption={title}
          rows={rows}
          rowKey={row => row.key}
          stackedBelow={32}
          columns={[
            { key: 'content', label: t('columns.content'), render: row => <CanvasLink href={row.href}>{row.title}</CanvasLink> },
            { key: 'type', label: t('columns.type'), width: '25%', render: row => types.has(row.contentType) ? types(row.contentType) : row.contentType },
            { key: 'date', label: t(category === 'waiting' ? 'columns.submitted' : 'columns.updated'), width: '25%', render: row =>
              row.date && Number.isFinite(Date.parse(row.date))
                ? <time dateTime={row.date}>{format.dateTime(new Date(row.date), { dateStyle: 'medium', timeStyle: 'short' })}</time>
                : '—' },
          ]}
        />
      ) : <p className="border-t border-border py-2 text-sm text-muted-foreground">{t(`${category}.empty`)}</p>}
    </section>
  );
}
