'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import type { ResourceDocument } from '@/content-engine/schema/bundle';
import { CanvasButton as Button } from '@/features/canvas/ui';
import { SectionCard } from '@/features/staff-ui/components';
import type { ResourceFilesState } from '@/features/resources/files-pilot';

const copy = {
  en: {
    title: 'VFuture Files PDF', choose: 'Choose a PDF (up to 4 MiB)', upload: 'Submit PDF for review',
    refresh: 'Check Files release status', read: 'Open PDF', select: 'Choose a PDF before uploading.',
    network: 'Files could not complete this request. Try again.',
    empty: 'Choose an approved PDF for this public resource. A Files publisher will review it.',
    uploading: 'Upload interrupted. Select the same PDF and filename to resume.',
    review: 'Waiting for a Files publisher. Check here after publication.',
    published: 'Published in VFuture Files.',
    withdrawn: 'The Files release was withdrawn.',
    unpublish: 'Unpublish resource',
    confirmUnpublish: 'Unpublish this resource? Academy will stop public PDF delivery in VFuture Files first.',
    pendingReview: 'Complete the Files review before unpublishing this resource.',
    unpublishFailed: 'Academy could not unpublish this resource. Reload and try again.',
  },
  vi: {
    title: 'PDF trên VFuture Files', choose: 'Chọn tệp PDF (tối đa 4 MiB)', upload: 'Gửi PDF để xét duyệt',
    refresh: 'Kiểm tra trạng thái phát hành', read: 'Mở PDF', select: 'Hãy chọn tệp PDF trước khi tải lên.',
    network: 'Không thể hoàn tất yêu cầu trên Files. Vui lòng thử lại.',
    empty: 'Chọn tệp PDF đã được duyệt cho tài nguyên công khai này. Người phụ trách Files sẽ xét duyệt.',
    uploading: 'Quá trình tải lên bị gián đoạn. Chọn lại tệp PDF gốc với cùng tên để tiếp tục.',
    review: 'Đang chờ phát hành trên Files. Kiểm tra lại tại đây sau khi phát hành.',
    published: 'Đã phát hành trên VFuture Files.',
    withdrawn: 'Bản phát hành trên Files đã được thu hồi.',
    unpublish: 'Hủy công bố tài nguyên',
    confirmUnpublish: 'Hủy công bố tài nguyên này? Trước tiên, Academy sẽ ngừng cung cấp PDF công khai trên VFuture Files.',
    pendingReview: 'Hoàn tất xét duyệt trên Files trước khi hủy công bố tài nguyên này.',
    unpublishFailed: 'Academy không thể hủy công bố tài nguyên. Hãy tải lại trang rồi thử lại.',
  },
} as const;

async function readState(endpoint: string, init?: RequestInit) {
  const response = await fetch(endpoint, { ...init, cache: 'no-store' });
  if (!response.ok) throw new Error('Files request failed');
  return ((await response.json()) as { data: ResourceFilesState }).data;
}

export function ResourceFilesPilot({
  id, actorId, locale, writesEnabled, document, updatedAt,
}: {
  id: string;
  actorId: string;
  locale: 'en' | 'vi';
  writesEnabled: boolean;
  document: ResourceDocument;
  updatedAt: string;
}) {
  const t = copy[locale];
  const router = useRouter();
  const resourcePath = `/api/v1/studio/resources/${encodeURIComponent(id)}`;
  const scope = new URLSearchParams({ scope: 'central', actorId }).toString();
  const endpoint = `${resourcePath}/files?${scope}`;
  const [state, setState] = useState<ResourceFilesState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void readState(endpoint, { signal: controller.signal }).then(setState, () => {
      if (!controller.signal.aborted) setError(t.network);
    });
    return () => controller.abort();
  }, [endpoint, t.network]);

  async function run(method: 'POST' | 'PATCH', body?: FormData) {
    setBusy(true);
    setError('');
    try {
      setState(await readState(endpoint, { method, body }));
    } catch {
      setError(t.network);
    } finally {
      setBusy(false);
    }
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) {
      setError(t.select);
      return;
    }
    void run('POST', form);
  }

  async function unpublishResource() {
    if (!window.confirm(t.confirmUnpublish)) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${resourcePath}?${scope}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document, expectedUpdatedAt: updatedAt, unpublish: true }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(result?.error?.code === 'FILES_RELEASE_PENDING' ? t.pendingReview : t.unpublishFailed);
        return;
      }
      router.push('/studio/resources');
      router.refresh();
    } catch {
      setError(t.unpublishFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard title={t.title} columns={1}>
      <p className="text-sm" aria-live="polite">{state ? t[state.status] : null}</p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {writesEnabled && (state?.status === 'empty' || state?.status === 'uploading') ? (
        <form onSubmit={upload} className="grid gap-3">
          <label className="flex flex-col gap-2 text-sm">
            {t.choose}
            <input required name="file" type="file" accept=".pdf,application/pdf" disabled={busy} />
          </label>
          <Button type="submit" disabled={busy}>{t.upload}</Button>
        </form>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => void run('PATCH')} disabled={busy}>{t.refresh}</Button>
        {state?.status === 'published' && state.url ? <a href={state.url} className="underline">{t.read}</a> : null}
        {writesEnabled && (state?.status === 'review' || state?.status === 'published' || state?.status === 'withdrawn') ? (
          <Button type="button" variant="outline" onClick={() => void unpublishResource()} disabled={busy}>{t.unpublish}</Button>
        ) : null}
      </div>
    </SectionCard>
  );
}
