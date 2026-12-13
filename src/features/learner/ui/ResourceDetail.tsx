import { useTranslations } from 'next-intl';
import { ArrowUpRight, Paperclip, FileText } from 'lucide-react';
import '@/features/workspace-ui/learner/explore.css';

import { FrameScope, RenderScope } from '@/content-engine/render/render-context';
import { StaticRichContent } from '@/features/ecosystem/ui/StaticRichContent';
import type { LocalizedResource, ResourceListFilter } from '@/features/resources/service';
import { learnerMediaHref } from '@/features/media/urls';
import { DetailPage } from '@/features/workspace-ui/learner/DetailPage';
import { PageHeader } from '@/features/workspace-ui/ui/PageHeader';
import { Card, StateTag } from '@/features/workspace-ui/ui/primitives';
import { routes } from '@/lib/routes';

export type DetailTranslate = (key: string, values?: Record<string, string | number>) => string;

/**
 * Learner resource detail on DetailPage. The body is one Card; engine blocks inside it render flat
 * (FrameScope depth 1), so no card nests in a card. The aside holds attachments and tags and only
 * renders when either exists.
 */
export function ResourceDetail({ resource, listContext, t }: { resource: LocalizedResource; listContext: ResourceListFilter; t: DetailTranslate }) {
  const learner = useTranslations('learner');
  const hasAside = resource.attachments.length > 0 || resource.tags.length > 0;
  return <DetailPage
    header={<PageHeader
      crumbs={[{ label: learner('focus.explore'), href: routes.learner.explore() }, { label: learner('focus.resources'), href: routes.learner.resources(listContext) }, { label: resource.title }]}
      kicker={t(`types.${resource.resourceType}`)}
      tags={resource.pathways.length ? resource.pathways.map((pathway) => <StateTag key={pathway} plain>{t(`pathways.${pathway}`)}</StateTag>) : null}
      title={resource.title}
      lead={resource.summary}
    >
      {resource.attachments.length > 0 && <a className="vf-explore-jump" href="#resource-attachments">
        <Paperclip size={16} aria-hidden />{t('attachments')} ({resource.attachments.length})
      </a>}
    </PageHeader>}
    aside={hasAside ? <>
      {resource.attachments.length ? <Card title={t('attachments')} titleId="resource-attachments" focusableTitle>
        <ul className="vf-l-rows">{resource.attachments.map((attachment) => {
          const href = learnerMediaHref(attachment.src);
          return <li key={`${attachment.label}:${href}`}>
            <a href={href} {...('url' in attachment.src ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="vf-l-row vf-l-row-link vf-resource-file">
              {attachment.label}
              {'url' in attachment.src ? <ArrowUpRight size={17} aria-hidden /> : <FileText size={17} aria-hidden />}
            </a>
          </li>;
        })}</ul>
      </Card> : null}
      {resource.tags.length ? <Card title={t('tags')}>
        <ul className="vf-l-tags">{resource.tags.map((tag) => <li key={tag}><StateTag plain>{tag}</StateTag></li>)}</ul>
      </Card> : null}
    </> : undefined}
  >
    <Card as="div">
      <RenderScope ownerLevel={1} blocks={resource.body.blocks}>
        <FrameScope depth={1}><StaticRichContent content={resource.body} /></FrameScope>
      </RenderScope>
    </Card>
  </DetailPage>;
}
