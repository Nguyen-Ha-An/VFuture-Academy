// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ResourceFilesPilot } from '@/features/resources/ui/ResourceFilesPilot';

vi.mock('@/features/staff-ui/components', () => ({
  SectionCard: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('withdraws only the current PDF even when uploads are paused and retries after a lost response', async () => {
  const updatedAt = '2026-12-10T02:30:00.000Z';
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { status: 'published' } }))
    .mockRejectedValueOnce(new Error('Lost response'))
    .mockResolvedValueOnce(Response.json({ data: { status: 'withdrawn' } }));
  vi.stubGlobal('fetch', fetcher);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<ResourceFilesPilot id="files-stage4-pilot" actorId="staff" locale="en" writesEnabled={false} updatedAt={updatedAt} />);
  const button = await screen.findByRole('button', { name: 'Withdraw public PDF' });
  fireEvent.click(button);
  await screen.findByText('Files could not complete this request. Try again.');
  fireEvent.click(button);
  await screen.findByText(/Public PDF access has stopped/);
  expect(screen.queryByRole('button', { name: 'Withdraw public PDF' })).toBeNull();
  const endpoint = '/api/v1/studio/resources/files-stage4-pilot/files?scope=central&actorId=staff';
  const options = { method: 'DELETE', headers: { 'If-Match': JSON.stringify(updatedAt) }, cache: 'no-store' };
  expect(fetcher).toHaveBeenNthCalledWith(2, endpoint, options);
  expect(fetcher).toHaveBeenNthCalledWith(3, endpoint, options);
});
