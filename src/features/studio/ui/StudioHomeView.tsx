import { useTranslations } from 'next-intl';
import type { StudioHomeData } from '@/features/studio/home-data';
import { StaffPageHeader } from '@/features/workspace/ui/StaffPageHeader';
import { routes } from '@/lib/routes';
import { StudioHomeAnchor } from './home/StudioHomeAnchor';

export type StudioHomeViewProps = { data: StudioHomeData };

export function StudioHomeView({ data: { content, reviews } }: StudioHomeViewProps) {
  const t = useTranslations('staffUi.studio.home');
  return (
    <section className="canvas-studio-home canvas-page w-full min-w-0 space-y-5">
      <StaffPageHeader title={t('title')} />
      {content.state === 'hidden' && reviews.state === 'hidden' ? (
        <p className="text-sm text-muted-foreground">{t('noActions')}</p>
      ) : null}
      {content.state === 'unavailable' ? <p role="status">{t('contentUnavailable')}</p> : null}
      {content.state === 'ready' ? (
        <>
          <StudioHomeAnchor category="changes" rows={content.changes} href={routes.studio.library({ status: 'changes_requested' })} />
          <StudioHomeAnchor category="drafts" rows={content.drafts} href={routes.studio.library({ status: 'draft' })} />
        </>
      ) : null}
      {reviews.state === 'unavailable' ? <p role="status">{t('waiting.unavailable')}</p> : null}
      {reviews.state === 'ready' ? (
        <StudioHomeAnchor category="waiting" rows={reviews.waiting} href={routes.studio.reviews({ status: 'pending' })} />
      ) : null}
    </section>
  );
}
