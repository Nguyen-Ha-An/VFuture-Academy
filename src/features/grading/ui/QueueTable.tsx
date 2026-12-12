'use client';

import { useEffect } from 'react';
import { useFormatter, useTranslations } from 'next-intl';

import { CanvasButton, CanvasDataTable } from '@/features/canvas/ui';
import { StatusBadge } from '@/features/staff-ui/components/StatusBadge';
import type { GradingQueueItem } from '../queue';
import { workbenchHref } from '../queue-navigation';

/** Only remember a position when following a grading link. Store no learner data. */
export function rememberQueuePosition(back: string) {
  try {
    window.sessionStorage.setItem('grading:position', JSON.stringify({ back, top: window.scrollY }));
  } catch {
    // Storage may be disabled. Return links remain usable.
  }
}

export function QueueTable({ items, back }: { items: GradingQueueItem[]; back: string }) {
  const t = useTranslations('staffUi.grading.work');
  const grading = useTranslations('studio.grading');
  const format = useFormatter();
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = JSON.parse(window.sessionStorage.getItem('grading:position') ?? 'null');
        if (saved?.back !== back || !Number.isFinite(saved.top)) return;
        window.sessionStorage.removeItem('grading:position');
        window.scrollTo({ top: saved.top, behavior: 'instant' });
      } catch {
        // No stored position.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [back]);

  return <CanvasDataTable
    caption={t('title')} rows={items} rowKey={item => item.kind + ':' + item.id} stackedBelow={57}
    columns={[
      { key: 'learner', label: grading('table.learner'), render: item => <>
        <span className="block font-semibold">{item.learnerName}</span>
        {item.branchName && <span className="block text-sm font-normal text-muted-foreground">{item.branchName}</span>}
      </> },
      { key: 'kind', label: t('type'), render: item => t(item.kind) },
      { key: 'assessment', label: t('assessment'), render: item => <>
        <span className="block font-medium">{item.itemTitle}</span>
        <span className="block text-sm text-muted-foreground">{item.courseTitle} · {t('versionNumber', { number: item.version })}</span>
      </> },
      { key: 'submittedAt', label: grading('table.submittedAt'), render: item => <>
        <time dateTime={item.submittedAt}>{format.dateTime(new Date(item.submittedAt), { dateStyle: 'medium', timeStyle: 'short' })}</time>
        <span className="block text-sm text-muted-foreground">{t('attempt', { number: item.attemptNo })}{item.late ? ' · ' + grading('lateSnapshot') : ''}</span>
      </> },
      { key: 'status', label: grading('table.status'), render: item =>
        <StatusBadge kind={item.kind === 'assignment' ? 'submission' : 'examAttempt'} value={item.status}
          label={t('statuses.' + item.status)} className="whitespace-normal" /> },
      { key: 'action', label: grading('table.action'), render: item =>
        <CanvasButton variant="outline" size="sm" href={workbenchHref(item, back)} onClick={() => rememberQueuePosition(back)}>
          {['submitted', 'in_review', 'pending_manual'].includes(item.status) ? grading('gradeAction') : t('view')}
        </CanvasButton> },
    ]}
  />;
}
