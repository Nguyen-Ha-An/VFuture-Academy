'use client';

import { useTranslations } from 'next-intl';
import { CanvasButton } from '@/features/canvas/ui';
import { StaffPageHeader } from '@/features/workspace/ui/StaffPageHeader';
import { routes } from '@/lib/routes';
import type { GradingQueuePage } from '../queue';
import { workbenchHref } from '../queue-navigation';
import { QueueTable, rememberQueuePosition } from './QueueTable';

export type GradingHomeOverview = Pick<GradingQueuePage, 'items' | 'summary'>;

type Props = {
  workload?: GradingHomeOverview | null;
  destination?: { key: string; href: string };
};

export function GradingHomeView({ workload, destination }: Props) {
  const nav = useTranslations('gradingNav');
  const home = useTranslations('staffUi.grading.home');
  const t = useTranslations('staffUi.grading.work');
  if (workload === undefined) {
    return <StaffPageHeader title={nav('overview')} description={t('noGrading')}
      actions={destination && <CanvasButton href={destination.href}>{nav(destination.key)}</CanvasButton>} />;
  }
  const back = routes.grading.dashboard();
  const first = workload?.items[0];
  return <section className="canvas-page w-full min-w-0 space-y-5">
    <StaffPageHeader title={nav('overview')} description={workload ? t('summary', workload.summary) : undefined}
      actions={<>
        <CanvasButton variant="outline" href={routes.grading.queue()}>{home('oldest.openQueue')}</CanvasButton>
        {first
          ? <CanvasButton href={workbenchHref(first, back)} onClick={() => rememberQueuePosition(back)}>{home('gradeNext')}</CanvasButton>
          : <CanvasButton disabled aria-describedby="no-grading-work">{home('gradeNext')}</CanvasButton>}
      </>} />
    {workload && first ? <>
      <h2 className="text-lg font-semibold">{home('oldest.title')}</h2>
      <QueueTable items={workload.items.slice(0, 5)} back={back} />
    </> : <p id="no-grading-work" role={workload ? 'status' : 'alert'}>
      {workload ? home('gradeNextEmpty') : home('gradeNextUnavailable')}
    </p>}
  </section>;
}
