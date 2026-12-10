// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ResourceDocument } from '@/content-engine/schema/bundle';
import { ResourceFilesPilot } from '@/features/resources/ui/ResourceFilesPilot';

const navigation = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => navigation }));
vi.mock('@/features/staff-ui/components', () => ({
  SectionCard: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('keeps the source editor open on a pending Files review and retries the same unpublish request', async () => {
  const document = { id: 'files-stage4-pilot' } as ResourceDocument;
  const updatedAt = '2026-12-10T02:30:00.000Z';
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { status: 'review' } }))
    .mockResolvedValueOnce(Response.json({ error: { code: 'FILES_RELEASE_PENDING' } }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ data: { status: 'draft' } }));
  vi.stubGlobal('fetch', fetcher);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<ResourceFilesPilot
    id={document.id}
    actorId="staff"
    locale="en"
    writesEnabled
    document={document}
    updatedAt={updatedAt}
  />);

  const button = await screen.findByRole('button', { name: 'Unpublish resource' });
  fireEvent.click(button);
  await screen.findByText('Complete the Files review before unpublishing this resource.');
  expect(navigation.push).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/studio/resources'));

  const endpoint = '/api/v1/studio/resources/files-stage4-pilot?scope=central&actorId=staff';
  const request = {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ document, expectedUpdatedAt: updatedAt, unpublish: true }),
  };
  expect(fetcher).toHaveBeenNthCalledWith(2, endpoint, request);
  expect(fetcher).toHaveBeenNthCalledWith(3, endpoint, request);
});
