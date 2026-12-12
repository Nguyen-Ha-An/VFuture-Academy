import { academyBackend } from '@/lib/identity/provider';
import 'server-only';
import { getLocale } from 'next-intl/server';
import { actorDisplayNames } from '@/features/admin/actor-directory';
import type { ContentRow, ReviewRow, ReviewPreview } from '@/features/admin/components/ContentReviewWorkspace';
import { pinnedBankPreview } from '@/features/content-review/pinned-bank-preview';
import { createContentReviewService, type ContentReviewDatabase } from '@/features/admin/content-review';
import { contentEditorHref } from '@/features/content-review/lifecycle';
import { studioPageContext } from '@/features/workspace/context';
import { can, type Permission } from '@/lib/permissions';
import { routes } from '@/lib/routes';
import { supabaseService } from '@/lib/supabase/server';
import { localizedTitle, rowStage } from './ui/home/stages';

type StudioContext = Awaited<ReturnType<typeof studioPageContext>>;
type Record_ = Record<string, unknown>;

const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
const record = (value: unknown): Record_ | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record_) : null);

function contentKey(type: unknown, id: unknown) {
  return `${String(type)}:${String(id)}`;
}

const EDITING: Record<string, Permission> = {
  course: 'course.edit',
  resource: 'resource.edit',
  opportunity: 'opportunity.edit',
  project: 'project.edit',
  bank_question: 'bank.edit',
  media_asset: 'media.upload',
};

// Match both typedContentPageContext (opening the destination) and typedContentContext
// (creating a record). Generic create alone cannot open the non-course editors.
function canOpenEditor(permissions: Permission[], type: string) {
  if (!Object.hasOwn(EDITING, type)) return false;
  if (type === 'course') return permissions.includes('content.read') || permissions.includes('course.read');
  return permissions.includes('content.edit') || permissions.includes(EDITING[type]);
}

function canEdit(permissions: Permission[], type: string) {
  return canOpenEditor(permissions, type) && (permissions.includes('content.edit') || permissions.includes(EDITING[type]));
}

function inScope(row: ContentRow, scope: StudioContext['scope']) {
  return row.editable !== false && (scope.kind === 'central' || (row.ownership_kind === 'branch' && row.owner_branch_id === scope.branchId));
}

function editorLink(row: ContentRow, context: StudioContext) {
  if (!inScope(row, context.scope) || !canEdit(context.permissions, row.content_type)
    || !row.studio_href?.startsWith('/studio/') || !row.content_id) return null;
  return contentEditorHref(row.content_type, row.content_id, row.studio_href);
}

export type StudioTask = {
  key: string;
  title: string;
  contentType: string;
  href: string;
  date: string | null;
};

type Section<T> = { state: 'hidden' } | { state: 'unavailable' } | ({ state: 'ready' } & T);
export type StudioHomeData = {
  content: Section<{ drafts: StudioTask[]; changes: StudioTask[] }>;
  reviews: Section<{ waiting: StudioTask[] }>;
};

const TASK_LIMIT = 5;

function time(value: string | null) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function studioHomeData(): Promise<StudioHomeData> {
  const [context, locale] = await Promise.all([studioPageContext(), getLocale()]);
  const { permissions, scope } = context;
  const reviewer = scope.kind === 'central' && permissions.includes('content.review');
  const author = Object.keys(EDITING).some((type) => canEdit(permissions, type));
  const canRead = permissions.some((permission) => ['content.read', 'course.read', 'resource.edit', 'opportunity.edit', 'project.edit', 'media.upload', 'bank.edit'].includes(permission));
  const data: StudioHomeData = { content: { state: 'hidden' }, reviews: { state: 'hidden' } };
  if (!reviewer && !(author && canRead)) return data;

  const service = createContentReviewService({ database: supabaseService() as unknown as ContentReviewDatabase, actor: context.actor, scope });
  const [contentRows, reviewRows] = await Promise.all([
    canRead ? service.listContent().then(rows => rows as ContentRow[], () => null) : null,
    reviewer ? service.listReviews().then(rows => rows as ReviewRow[], () => null) : null,
  ]);

  if (author && canRead) {
    if (!contentRows) data.content = { state: 'unavailable' };
    else {
      const drafts: StudioTask[] = [];
      const changes: StudioTask[] = [];
      for (const row of contentRows) {
        const stage = rowStage(row);
        if (stage !== 'draft' && stage !== 'changes_requested') continue;
        const href = editorLink(row, context);
        if (!href) continue;
        (stage === 'draft' ? drafts : changes).push({
          key: contentKey(row.content_type, row.content_id),
          title: localizedTitle(row.title, locale) || row.content_id,
          contentType: row.content_type,
          href,
          date: text(row.updated_at),
        });
      }
      const latest = (tasks: StudioTask[]) => tasks.sort((a, b) => time(b.date) - time(a.date)).slice(0, TASK_LIMIT);
      data.content = { state: 'ready', drafts: latest(drafts), changes: latest(changes) };
    }
  }

  if (reviewer) {
    if (!reviewRows) data.reviews = { state: 'unavailable' };
    else {
      const titles = new Map(contentRows?.map(row => [contentKey(row.content_type, row.content_id), row.title]));
      const waiting = reviewRows
        .filter(row => row.status === 'pending' && row.id && row.content_id)
        .sort((a, b) => time(a.submitted_at) - time(b.submitted_at))
        .slice(0, TASK_LIMIT)
        .map(row => ({
          key: row.id,
          title: localizedTitle(titles.get(contentKey(row.content_type, row.content_id)), locale) || row.content_id,
          contentType: row.content_type,
          href: routes.studio.review(row.id, { returnTo: routes.studio.reviews({ status: 'pending' }) }),
          date: text(row.submitted_at),
        }));
      data.reviews = { state: 'ready', waiting };
    }
  }
  return data;
}

// ---------------------------------------------------------------- /studio/library

export type StudioLibraryData = {
  rows: ContentRow[];
  scope: Awaited<ReturnType<typeof studioPageContext>>['scope'];
  actorId: string;
  branches: { id: string; name: string }[];
  creatableTypes: string[];
  requestableKeys: string[];
  deletableMediaIds: string[];
};

export async function studioLibraryData(): Promise<StudioLibraryData> {
  const context = await studioPageContext();
  const service = createContentReviewService({ database: supabaseService() as unknown as ContentReviewDatabase, actor: context.actor, scope: context.scope });
  const { permissions, scope } = context;
  const creatableTypes = Object.entries(EDITING)
    .filter(([kind, permission]) => canOpenEditor(permissions, kind)
      && (permissions.includes('content.create') || permissions.includes(kind === 'course' ? 'course.create' : permission)))
    .map(([kind]) => kind);
  const rows = (await service.listContent() as ContentRow[]).map(row => {
    const local = inScope(row, scope);
    // Shared publications keep their learner route. A row in this scope need not
    // be editable by this actor, even if the CMS returned a Studio destination.
    const learnerHref = row.studio_href?.startsWith('/app/') ? row.studio_href : '';
    const workflowAllowed = local && (permissions.includes('content.read') || permissions.includes(EDITING[row.content_type])
      || permissions.includes('content.review') || permissions.includes('content.publish'));
    return { ...row, workflowAllowed, studio_href: editorLink(row, context) ?? learnerHref };
  });
  const requestableKeys = rows
    .filter(row => permissions.includes('content.review.request') && inScope(row, scope) && row.revision_key)
    .map(row => contentKey(row.content_type, row.content_id));
  return {
    rows,
    scope,
    actorId: context.actor.userId,
    branches: context.branches.map((branch) => ({ id: branch.id, name: branch.name })),
    creatableTypes,
    requestableKeys,
    deletableMediaIds: academyBackend() === 'azure'
      ? rows.filter(row => row.content_type === 'media_asset' && inScope(row, scope) && canEdit(permissions, row.content_type)).map(row => row.content_id)
      : [],
  };
}

// ---------------------------------------------------------------- /studio/reviews

export type StudioReviewsData = {
  rows: ReviewRow[];
  scope: StudioLibraryData['scope'];
  actorId: string;
  branches: { id: string; name: string }[];
  canReview: boolean;
  canPublish: boolean;
  publishableTypes: string[];
  /** Content titles as stored ({vi,en} or string) keyed `type:id`; missing keys fall back to the id. */
  titles: Record<string, unknown>;
  /** Submitter display names keyed by lower-cased user id. */
  submitters: Record<string, string>;
};

export async function studioReviewsData(): Promise<StudioReviewsData> {
  const context = await studioPageContext();
  const service = createContentReviewService({ database: supabaseService() as unknown as ContentReviewDatabase, actor: context.actor, scope: context.scope });
  const [rows, contentRows] = await Promise.all([
    service.listReviews() as Promise<ReviewRow[]>,
    // Titles are a convenience: a failed or forbidden content read leaves the ids in place.
    service.listContent().then((value) => (Array.isArray(value) ? value : []), () => []),
  ]);
  const titles: Record<string, unknown> = {};
  for (const value of contentRows) {
    const row = record(value);
    if (row && text(row.content_id) && row.title !== undefined && row.title !== null) titles[contentKey(row.content_type, row.content_id)] = row.title;
  }
  const people = await actorDisplayNames(rows.map((row) => row.submitted_by ?? null));
  const submitters = Object.fromEntries([...people.entries()].map(([id, actor]) => [id, actor.name]));
  const central = { kind: 'central' } as const;
  const publishableTypes = [
    ...([['course', 'course.publish'], ['bank_question', 'bank.publish'], ['resource', 'resource.publish'], ['opportunity', 'opportunity.publish']] as const)
      .filter(([, permission]) => can(context.actor, permission, central))
      .map(([type]) => type),
    'project',
    'media_asset',
  ];
  return {
    rows,
    scope: context.scope,
    actorId: context.actor.userId,
    branches: context.branches.map((branch) => ({ id: branch.id, name: branch.name })),
    canReview: context.scope.kind === 'central' && can(context.actor, 'content.review', central),
    canPublish: context.scope.kind === 'central' && can(context.actor, 'content.publish', central),
    publishableTypes,
    titles,
    submitters,
  };
}

/** Direct links authorize the selected immutable snapshot again; queue membership is not authority. */
export async function studioReviewData(reviewId: string): Promise<StudioReviewsData & { initialReview: ReviewPreview }> {
  const context = await studioPageContext();
  const service = createContentReviewService({ database: supabaseService() as unknown as ContentReviewDatabase, actor: context.actor, scope: context.scope });
  const initialReview = await pinnedBankPreview(await service.reviewPreview(reviewId)) as ReviewPreview;
  return { ...await studioReviewsData(), initialReview };
}
