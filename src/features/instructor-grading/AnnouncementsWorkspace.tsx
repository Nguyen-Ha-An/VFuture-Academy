'use client';

import { staffFetch } from '@/features/workspace/staff-fetch';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CanvasButton as Button, CanvasTextInput, CanvasTextArea } from '@/features/canvas/ui';
import { useUnsavedChanges } from '@/features/studio/ui/useUnsavedChanges';
import { WorkspaceApiError, readApiData, workspaceErrorMessage } from '@/features/studio/ui/client';
import type { BranchOption } from './types';
import { TeachingSelector } from './TeachingSelector';
import { useTeachingOptions } from './useTeachingOptions';

type Announcement = { id: string; title: string; body: string; status: 'draft' | 'published' | 'archived'; revision: number };
type Props = { branches: BranchOption[]; locale: 'vi' | 'en' };

export function AnnouncementsWorkspace({ branches, locale }: Props) {
  const vi = locale === 'vi';
  const selection = useTeachingOptions(branches, locale, 'announcement');
  const { branchId, value: courseId } = selection;
  const [rows, setRows] = useState<Announcement[] | null>(null);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const dirty = title !== (editing?.title ?? '') || body !== (editing?.body ?? '');
  const valid = !!title.trim() && !!body.trim() && title.length <= 200 && body.length <= 20000;
  const current = rows?.find(row => row.id === editing?.id);
  const stale = !!editing && !!rows && (current?.revision !== editing.revision || current.status !== 'draft');
  const locked = busy || loading || !rows;
  const guard = useUnsavedChanges(dirty, save);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!branchId || !courseId) { setRows(null); setLoading(false); return; }
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ branchId, courseId });
      const data = await readApiData<{ announcements: Announcement[] }>(
        await staffFetch(`/api/v1/teaching/announcements?${query}`, { signal, cache: 'no-store' }));
      if (!signal?.aborted) setRows(data.announcements);
    } catch (cause) {
      if (!signal?.aborted) {
        setRows(null);
        setError(workspaceErrorMessage(cause, vi ? 'Không thể tải thông báo.' : 'Could not load announcements.'));
      }
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [branchId, courseId, vi]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function edit(row: Announcement | null) {
    setEditing(row);
    setTitle(row?.title ?? '');
    setBody(row?.body ?? '');
    setMessage('');
    setError('');
  }
  async function changeSelection(apply: () => void) {
    if (busy || !await guard.requestLeave()) return;
    edit(null);
    setRows(null);
    apply();
  }
  async function openEditor(row: Announcement | null) {
    if (locked || !await guard.requestLeave()) return;
    edit(row);
    heading.current?.focus();
  }
  async function save() {
    if (!branchId || !courseId || !valid || locked || !dirty || stale) return false;
    if (editing && (!Number.isSafeInteger(editing.revision) || editing.revision < 1)) {
      setError(vi ? 'Mở lại bản nháp trước khi lưu.' : 'Reopen the draft before saving.');
      return false;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const url = editing ? `/api/v1/teaching/announcements/${encodeURIComponent(editing.id)}` : '/api/v1/teaching/announcements';
      await readApiData(await staffFetch(url, {
        method: editing ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(editing ? { title, body, expectedRevision: editing.revision } : { branchId, courseId, title, body }),
      }));
      edit(null);
      setMessage(vi ? 'Đã lưu bản nháp.' : 'Draft saved.');
      await load();
      return true;
    } catch (cause) {
      setError(cause instanceof WorkspaceApiError && ['STALE_ANNOUNCEMENT', 'INVALID_ANNOUNCEMENT_STATE'].includes(cause.code)
        ? (vi ? 'Thông báo đã thay đổi. Nội dung bạn đang sửa vẫn được giữ. Hãy tải lại danh sách để xem bản mới.' : 'Another operator changed this announcement. Your text is retained. Refresh announcements to review the latest version.')
        : workspaceErrorMessage(cause, vi ? 'Không thể lưu. Nội dung vẫn được giữ.' : 'Could not save. Your text is retained.'));
      return false;
    } finally { setBusy(false); }
  }
  async function action(row: Announcement, kind: 'publish' | 'archive') {
    if (locked || dirty || !branchId || !courseId) return;
    if (!Number.isSafeInteger(row.revision) || row.revision < 1) {
      setError(vi ? 'Tải lại thông báo trước khi cập nhật.' : 'Reload announcements before updating.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await readApiData(await staffFetch(`/api/v1/teaching/announcements/${encodeURIComponent(row.id)}/${kind}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedRevision: row.revision }),
      }));
      edit(null);
      setMessage(kind === 'publish'
        ? (vi ? 'Học viên đã có thể xem thông báo.' : 'Learners can now read this announcement.')
        : (vi ? 'Thông báo đã được ẩn khỏi học viên.' : 'This announcement is hidden from learners.'));
      await load();
    } catch (cause) {
      setError(cause instanceof WorkspaceApiError && ['STALE_ANNOUNCEMENT', 'INVALID_ANNOUNCEMENT_STATE'].includes(cause.code)
        ? (vi ? 'Thông báo đã thay đổi. Tải lại và xem phiên bản mới.' : 'This announcement changed. Refresh and review the latest version.')
        : workspaceErrorMessage(cause, vi ? 'Không thể cập nhật thông báo.' : 'Could not update announcement.'));
    } finally { setBusy(false); }
  }
  const statuses = vi ? { draft: 'Bản nháp', published: 'Đã công bố', archived: 'Đã lưu trữ' }
    : { draft: 'Draft', published: 'Published', archived: 'Archived' };
  return <div className="canvas-page mx-auto max-w-7xl space-y-6 [overflow-wrap:anywhere]">
    <header>
      <Link href="/grading" className="text-sm text-muted-foreground">← {vi ? 'Giảng dạy' : 'Teaching'}</Link>
      <h1 tabIndex={-1} className="mt-2 text-2xl font-semibold">{vi ? 'Thông báo' : 'Announcements'}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{vi ? 'Khi công bố, học viên ở mọi phiên bản khóa học tại trường đã chọn sẽ thấy thông báo.' : 'Publishing reaches learners in all versions of the course at the selected school.'}</p>
    </header>
    <TeachingSelector {...{ selection, branches, locale, busy }} change={changeSelection} />
    {courseId ? <>
      {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive p-3">
        <p role="alert" className="text-sm">{error}</p>
        <Button variant="outline" size="sm" disabled={busy || loading} onClick={() => void load()}>{vi ? 'Tải lại danh sách' : 'Refresh announcements'}</Button>
      </div>}
      {message && <p role="status">{message}</p>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.9fr)] xl:items-start">
        <section className="canvas-panel min-w-0 space-y-4 p-3 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{vi ? 'Thông báo trong khóa học' : 'Course announcements'}</h2>
            <Button variant="outline" disabled={locked} onClick={() => void openEditor(null)}>{vi ? 'Tạo mới' : 'New'}</Button>
          </div>
          {loading ? <p role="status">{vi ? 'Đang tải…' : 'Loading…'}</p> : rows?.length === 0
            ? <p className="canvas-empty text-sm">{vi ? 'Chưa có thông báo.' : 'No announcements yet.'}</p>
            : <ul className="divide-y">{rows?.map(row => <li key={row.id} className="space-y-2 py-4">
              <div className="flex flex-wrap justify-between gap-2">
                <strong className="min-w-0">{row.title}</strong>
                <span className="text-sm text-muted-foreground">{statuses[row.status]}</span>
              </div>
              <details className="text-sm">
                <summary className="min-h-9 cursor-pointer py-2 text-primary">{vi ? 'Đọc nội dung thông báo' : 'Read announcement'}</summary>
                <p className="whitespace-pre-wrap leading-relaxed">{row.body}</p>
              </details>
              <div className="flex flex-wrap gap-2">
                {row.status === 'draft' && <>
                  <Button size="sm" variant="outline" disabled={locked} onClick={() => void openEditor(row)}>{vi ? 'Sửa bản nháp' : 'Edit draft'}</Button>
                  <Button size="sm" disabled={locked || dirty} onClick={() => void action(row, 'publish')}>{vi ? 'Công bố' : 'Publish'}</Button>
                </>}
                {row.status !== 'archived' && <Button size="sm" variant="outline" disabled={locked || dirty} onClick={() => void action(row, 'archive')}>{vi ? 'Lưu trữ' : 'Archive'}</Button>}
              </div>
            </li>)}</ul>}
        </section>
        <section className="canvas-panel grid min-w-0 grid-cols-1 gap-4 p-3 sm:p-5 xl:sticky xl:top-20">
          <h2 ref={heading} tabIndex={-1} className="font-semibold">{editing ? (vi ? 'Sửa bản nháp' : 'Edit draft') : (vi ? 'Bản nháp mới' : 'New draft')}</h2>
          {stale && <p role="alert">{vi ? 'Bản nháp này đã thay đổi. Sao chép nội dung cần giữ trước khi mở lại bản nháp hoặc tạo mới.' : 'This draft has changed. Copy any edits you need before reopening the draft or starting a new one.'}</p>}
          <CanvasTextInput label={vi ? 'Tiêu đề' : 'Title'} disabled={locked} value={title} onChange={setTitle} maxLength={200} />
          <CanvasTextArea label={vi ? 'Nội dung' : 'Message'} disabled={locked} value={body} onChange={setBody} maxLength={20000} />
          <p className="text-sm text-muted-foreground">{vi ? 'Nhập tiêu đề (tối đa 200 ký tự) và nội dung (tối đa 20.000 ký tự). Lưu bản nháp trước khi công bố.' : 'Enter a title (up to 200 characters) and a message (up to 20,000). Save the draft before publishing.'}</p>
          {dirty && <p role="status" className="text-sm font-medium">{vi ? 'Có thay đổi chưa lưu' : 'Unsaved changes'}</p>}
          <Button disabled={locked || !dirty || !valid || stale} onClick={() => void save()}>{vi ? 'Lưu bản nháp' : 'Save draft'}</Button>
        </section>
      </div>
    </> : !selection.notice && !selection.loading && !selection.error &&
      <p className="canvas-empty border-y border-border">{vi ? 'Chọn khóa học để bắt đầu' : 'Choose a course to begin'}</p>}
    {guard.dialog}
  </div>;
}
