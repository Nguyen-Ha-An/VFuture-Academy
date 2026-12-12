import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import enMessages from '@/messages/en.json';
import { staffUiTestMessages } from '@/messages/staff-ui';

const mocks = vi.hoisted(() => ({ context: vi.fn(), listContent: vi.fn(), listReviews: vi.fn(), reviewPreview: vi.fn(), pinnedPreview: vi.fn(async value => value), actors: vi.fn(), locale: 'en' }));
vi.mock('server-only', () => ({}));
vi.mock('next-intl/server', () => ({ getLocale: async () => mocks.locale }));
vi.mock('@/features/workspace/context', () => ({ studioPageContext: mocks.context }));
vi.mock('@/lib/supabase/server', () => ({ supabaseService: vi.fn(() => ({})) }));
vi.mock('@/features/admin/content-review', () => ({ createContentReviewService: () => ({ listContent: mocks.listContent, listReviews: mocks.listReviews, reviewPreview: mocks.reviewPreview }) }));
vi.mock('@/features/content-review/pinned-bank-preview', () => ({ pinnedBankPreview: mocks.pinnedPreview }));
vi.mock('@/features/admin/actor-directory', () => ({ actorDisplayNames: mocks.actors }));

import { studioHomeData, studioLibraryData, studioReviewsData, studioReviewData, type StudioHomeData } from '@/features/studio/home-data';
import { StudioHomeView } from '@/features/studio/ui/StudioHomeView';

const SUBMITTER = '00000000-0000-4000-8000-0000000000aa';
const branches = [{ id: 'ans', name: 'ANS · Hà Nội', city: null, createdAt: '' }];
const reviewer = { permissions: ['content.review', 'content.read', 'content.publish'], actor: { userId: 'reviewer', roles: [] }, scope: { kind: 'central' }, branches };
const author = { permissions: ['course.read', 'resource.edit'], actor: { userId: 'author', roles: [] }, scope: { kind: 'central' }, branches };

const content = [
  { content_type: 'course', content_id: 'python', title: { vi: 'Python cơ bản', en: 'Python basics' }, status: 'draft', review_status: 'pending', ownership_kind: 'central', owner_branch_id: null, updated_at: '2026-09-20T08:00:00Z', studio_href: '/studio/courses/python' },
  { content_type: 'course', content_id: 'ai', title: 'AI', status: 'published', review_status: 'published', ownership_kind: 'central', owner_branch_id: null, updated_at: '2026-09-10T08:00:00Z', studio_href: '/studio/courses/ai' },
  { content_type: 'resource', content_id: 'guide', title: { en: 'Guide' }, status: 'published', review_status: 'withdrawn', ownership_kind: 'branch', owner_branch_id: 'ans', updated_at: '2026-09-22T08:00:00Z', studio_href: '/studio/library?type=resource&id=guide' },
  { content_type: 'resource', content_id: 'old', title: 'Old', status: 'archived', review_status: null, ownership_kind: 'central', owner_branch_id: null, updated_at: '2026-01-01T00:00:00Z', studio_href: 'https://evil.example/x' },
  { content_type: 'media_asset', content_id: 'img', title: null, status: 'asset', review_status: null, ownership_kind: 'central', owner_branch_id: null, updated_at: '2026-09-01T00:00:00Z', studio_href: '/studio/media' },
];
const reviews = [
  { id: 'r2', content_type: 'course', content_id: 'python', status: 'pending', submitted_by: SUBMITTER, submitted_at: '2026-09-21T08:00:00Z', ownership_kind: 'central', owner_branch_id: null },
  { id: 'r1', content_type: 'resource', content_id: 'guide', status: 'pending', submitted_by: null, submitted_at: '2026-09-19T08:00:00Z', ownership_kind: 'branch', owner_branch_id: 'ans' },
  { id: 'r0', content_type: 'course', content_id: 'ai', status: 'published', submitted_by: SUBMITTER, submitted_at: '2026-09-09T08:00:00Z', ownership_kind: 'central', owner_branch_id: null },
];

function render(data: StudioHomeData, locale: 'en' | 'vi' = 'en') {
  const intl = { locale, messages: staffUiTestMessages(enMessages, 'en'), timeZone: 'UTC' } as unknown as ComponentProps<typeof NextIntlClientProvider>;
  return renderToStaticMarkup(createElement(NextIntlClientProvider, intl, createElement(StudioHomeView, { data })));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locale = 'en';
  mocks.listContent.mockResolvedValue(content);
  mocks.listReviews.mockResolvedValue(reviews);
  mocks.actors.mockResolvedValue(new Map([[SUBMITTER, { name: 'Nguyễn Minh Anh', avatarUrl: null, initials: 'MA' }]]));
});

describe('Studio tasks', () => {
  it('scopes each action to a permitted destination and omits non-actionable states', async () => {
    mocks.context.mockResolvedValue(author);
    mocks.listContent.mockResolvedValue([...content,
      { ...content[0], review_status: 'changes_requested' },
      { ...content[2], content_id: 'published', review_status: null },
      { ...content[2], content_id: 'unsafe', studio_href: 'https://example.com' },
      { ...content[2], content_id: 'shared', editable: false },
      { ...content[2], content_id: 'change', review_status: 'changes_requested' },
    ]);
    const data = await studioHomeData();
    if (data.content.state !== 'ready') throw new Error('content should be ready');
    expect(data.content.drafts.map(row => row.href)).toEqual(['/studio/resources/guide']);
    expect(data.content.changes.map(row => row.href)).toEqual(['/studio/resources/change']);
    expect(data.reviews.state).toBe('hidden');
    expect(mocks.listReviews).not.toHaveBeenCalled();
    expect(mocks.actors).not.toHaveBeenCalled();
    const html = render(data);
    expect(html).toContain('href="/studio/library?status=draft"');
    expect(html).toContain('href="/studio/library?status=changes_requested"');
    expect(html).not.toMatch(/Content by type|Recent content activity|Content metrics|Shortcuts|Waiting for review/);
  });

  it('limits each queue independently and sorts by latest edits or longest wait', async () => {
    mocks.context.mockResolvedValue({ ...reviewer, permissions: [...reviewer.permissions, 'resource.edit'] });
    const days = [5, 3, 6, 2, 7, 4, 1];
    mocks.listContent.mockResolvedValue(days.flatMap(day => [null, 'changes_requested'].map(status => ({
      ...content[2], status: 'draft', content_id: day + '-' + status, updated_at: '2026-09-0' + day, review_status: status,
    }))));
    mocks.listReviews.mockResolvedValue(days.map(day => ({ ...reviews[0], id: String(day), submitted_at: '2026-09-0' + day })));
    const data = await studioHomeData();
    if (data.content.state !== 'ready' || data.reviews.state !== 'ready') throw new Error('expected all task lists');
    for (const queue of [data.content.drafts, data.content.changes]) {
      expect(queue.map(row => row.date?.at(-1))).toEqual(['7', '6', '5', '4', '3']);
    }
    expect(data.reviews.waiting.map(row => row.key)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('links only pending reviews to their reauthorized detail without an actor-directory read', async () => {
    mocks.context.mockResolvedValue(reviewer);
    const data = await studioHomeData();
    expect(data.content.state).toBe('hidden');
    if (data.reviews.state !== 'ready') throw new Error('reviews should be ready');
    expect(data.reviews.waiting.map(row => row.title)).toEqual(['Guide', 'Python basics']);
    expect(data.reviews.waiting[0].href).toBe('/studio/reviews/r1?returnTo=%2Fstudio%2Freviews%3Fstatus%3Dpending');
    expect(mocks.actors).not.toHaveBeenCalled();
    expect(render(data)).toContain('href="/studio/reviews?status=pending"');
  });

  it('skips all queue reads for a read-only or publication-only role', async () => {
    mocks.context.mockResolvedValue({ ...reviewer, permissions: ['content.read', 'content.publish'] });
    const html = render(await studioHomeData());
    expect(html).toContain('There are no tasks');
    expect(mocks.listContent).not.toHaveBeenCalled();
    expect(mocks.listReviews).not.toHaveBeenCalled();
  });

  it('keeps partial failures distinct from empty and hidden lists', async () => {
    mocks.context.mockResolvedValue({ ...author, permissions: [...author.permissions, 'content.review'] });
    mocks.listContent.mockRejectedValue(new Error('database down'));
    const html = render(await studioHomeData());
    expect(html).toContain('temporarily unavailable');
    expect(html).toContain('/studio/reviews/r1?');
    expect(html).not.toContain('No drafts need attention');
  });
});

describe('library destinations', () => {
  const types = ['resource', 'opportunity', 'project', 'bank_question', 'media_asset'];
  const rows = types.map(type => ({ ...content[2], content_type: type, revision_key: 'v3' }));
  it('requires creation and destination access, and isolates legacy editor capabilities', async () => {
    mocks.context.mockResolvedValue({ ...author, permissions: ['content.read', 'content.create', 'project.edit'] });
    mocks.listContent.mockResolvedValue(rows);
    const data = await studioLibraryData();
    expect(data.creatableTypes).toEqual(['course', 'project']);
    expect(data.requestableKeys).toEqual([]);
    expect(data.rows.map(row => row.studio_href)).toEqual(['', '', '/studio/projects/guide', '', '']);
  });

  it('opens exact authorized editors and preserves shared learner destinations without management actions', async () => {
    mocks.context.mockResolvedValue({ ...author, permissions: ['content.read', 'content.edit', 'content.review.request'], scope: { kind: 'branch', branchId: 'ans' } });
    mocks.listContent.mockResolvedValue([...rows,
      { ...rows[0], content_id: 'shared', owner_branch_id: 'other', studio_href: '/app/resources/shared' },
      { ...rows[0], content_id: 'foreign', owner_branch_id: 'other' },
    ]);
    const data = await studioLibraryData();
    expect(data.creatableTypes).toEqual([]);
    expect(data.requestableKeys).toEqual(types.map(type => type + ':guide'));
    expect(data.rows.map(row => row.studio_href)).toEqual([
      '/studio/resources/guide', '/studio/opportunities/guide', '/studio/projects/guide', '/studio/bank/guide',
      '/studio/media?id=guide', '/app/resources/shared', '',
    ]);
    expect(data.rows.slice(-2).every(row => !row.workflowAllowed)).toBe(true);
  });
});

describe('studioReviewsData', () => {
  it('passes stored titles and submitter names, and keeps ids when the content read fails', async () => {
    mocks.context.mockResolvedValue(reviewer);
    const data = await studioReviewsData();
    expect(data.titles['course:python']).toEqual({ vi: 'Python cơ bản', en: 'Python basics' });
    expect(data.submitters).toEqual({ [SUBMITTER]: 'Nguyễn Minh Anh' });
    mocks.listContent.mockRejectedValue(new Error('forbidden'));
    expect((await studioReviewsData()).titles).toEqual({});
  });
});

describe('direct review links', () => {
  it('authorizes the selected immutable snapshot before loading queue metadata', async () => {
    mocks.context.mockResolvedValue(reviewer);
    const snapshot = { review: { id: 'immutable-review', status: 'pending' }, reviewed_source: { title: 'Frozen source' }, snapshot: { dependencies: [] } };
    mocks.reviewPreview.mockResolvedValue(snapshot);
    const data = await studioReviewData('immutable-review');
    expect(mocks.reviewPreview).toHaveBeenCalledWith('immutable-review');
    expect(mocks.pinnedPreview).toHaveBeenCalledWith(snapshot);
    expect(data.initialReview).toBe(snapshot);
    expect(mocks.reviewPreview.mock.invocationCallOrder[0]).toBeLessThan(mocks.listReviews.mock.invocationCallOrder[0]);
  });
  it('stops on service authorization failure without reading queue or pinned dependencies', async () => {
    mocks.context.mockResolvedValue(author);
    mocks.reviewPreview.mockRejectedValueOnce(new Error('Forbidden'));
    await expect(studioReviewData('immutable-review')).rejects.toThrow('Forbidden');
    expect(mocks.listReviews).not.toHaveBeenCalled();
    expect(mocks.pinnedPreview).not.toHaveBeenCalled();
  });
});
