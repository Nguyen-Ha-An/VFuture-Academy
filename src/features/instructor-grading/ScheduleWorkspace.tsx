'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { staffFetch } from '@/features/workspace/staff-fetch';
import { CanvasButton as Button, CanvasSelect } from '@/features/canvas/ui';
import { useUnsavedChanges } from '@/features/studio/ui/useUnsavedChanges';
import { readApiData, WorkspaceApiError, workspaceErrorMessage } from '@/features/studio/ui/client';
import { calendarMonth } from '@/features/workspace-ui/learner/calendar-model';
import type { BranchOption } from './types';
import { deadlineToLocal as localValue, deadlineToUtc as utcValue } from './schedule-time';
import { TeachingSelector } from './TeachingSelector';
import { useTeachingOptions } from './useTeachingOptions';

type Assignment = { itemId: string; blockId: string | null; title?: string };
type Schedule = Assignment & { dueAt: string | null; updatedAt: string };
type Data = { schedules: Schedule[]; assignments: Assignment[] };
type Props = { branches: BranchOption[]; locale: 'vi' | 'en' };
const keyOf = (item: Assignment) => JSON.stringify([item.itemId, item.blockId]);

export function ScheduleWorkspace({ branches, locale }: Props) {
  const vi = locale === 'vi';
  const selection = useTeachingOptions(branches, locale, 'schedule');
  const { branchId, value: versionId } = selection;
  const [data, setData] = useState<Data | null>(null);
  const [itemKey, setItemKey] = useState('');
  const [due, setDue] = useState('');
  const [savedDue, setSavedDue] = useState('');
  const [revision, setRevision] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [month, setMonth] = useState(() => calendarMonth().key);
  const calendar = calendarMonth(month);
  const dateInput = useRef<HTMLInputElement>(null);
  const assignments = data?.assignments ?? [];
  const schedules = data?.schedules ?? [];
  const item = assignments.find(candidate => keyOf(candidate) === itemKey);
  const latest = schedules.find(row => keyOf(row) === itemKey);
  const stale = !!data && !!itemKey && (latest?.updatedAt ?? null) !== revision;
  const dirty = !!itemKey && due !== savedDue;
  const locked = busy || loading || !data;
  const guard = useUnsavedChanges(dirty, save);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (!branchId || !versionId) { setData(null); setLoading(false); return; }
    setError('');
    setLoading(true);
    try {
      const query = new URLSearchParams({ branchId, courseVersionId: versionId, locale });
      const result = await readApiData<Data>(await staffFetch(`/api/v1/teaching/schedules?${query}`, { signal, cache: 'no-store' }));
      if (!signal?.aborted) setData(result);
    } catch (cause) {
      if (!signal?.aborted) {
        setData(null);
        setError(workspaceErrorMessage(cause, vi ? 'Không thể tải lịch.' : 'Could not load schedule.'));
      }
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [branchId, versionId, vi, locale]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function choose(key: string) {
    const next = schedules.find(row => keyOf(row) === key);
    const value = localValue(next?.dueAt ?? null);
    setItemKey(key);
    setDue(value);
    setSavedDue(value);
    setRevision(next?.updatedAt ?? null);
    setMessage('');
    setError('');
    if (value) setMonth(value.slice(0, 7));
  }
  async function changeSelection(apply: () => void) {
    if (busy || !await guard.requestLeave()) return;
    choose('');
    setData(null);
    apply();
  }
  async function changeAssignment(key: string) {
    if (!locked && await guard.requestLeave()) choose(key);
  }
  async function save(): Promise<boolean> {
    if (!item || !branchId || !versionId || locked || !dirty || stale) return false;
    if (!dateInput.current?.reportValidity()) return false;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await readApiData<{ schedule: Schedule }>(await staffFetch('/api/v1/teaching/schedules', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          branchId, courseVersionId: versionId, itemId: item.itemId, blockId: item.blockId,
          dueAt: utcValue(due), expectedUpdatedAt: revision,
        }),
      }));
      setRevision(result.schedule.updatedAt);
      setSavedDue(due);
      if (due) setMonth(due.slice(0, 7));
      setMessage(vi ? 'Đã lưu lịch.' : 'Schedule saved.');
      setData({ assignments, schedules: [...schedules.filter(row => keyOf(row) !== itemKey), result.schedule] });
      return true;
    } catch (cause) {
      setError(cause instanceof WorkspaceApiError && cause.code === 'STALE_SCHEDULE'
        ? vi ? 'Hạn nộp đã thay đổi. Hãy tải lại lịch để so sánh với nội dung bạn đã nhập.' : 'The deadline changed. Refresh the schedule to compare it with your edit.'
        : workspaceErrorMessage(cause, vi ? 'Không thể lưu lịch. Giá trị đang sửa vẫn được giữ.' : 'Could not save schedule. Your edit is retained.'));
      return false;
    } finally { setBusy(false); }
  }

  const itemLabel = (entry: Assignment) => assignments.find(candidate => keyOf(candidate) === keyOf(entry))?.title ?? entry.itemId;
  const dated = schedules.filter(entry => entry.dueAt).sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  const inputClass = 'min-h-11 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm';
  return <div className="canvas-page mx-auto max-w-7xl space-y-6 [overflow-wrap:anywhere]">
    <header>
      <Link href="/grading" className="text-sm text-muted-foreground">← {vi ? 'Giảng dạy' : 'Teaching'}</Link>
      <h1 tabIndex={-1} className="mt-2 text-2xl font-semibold">{vi ? 'Lịch học' : 'Schedule'}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{vi ? 'Hạn nộp hiển thị trong lịch và danh sách việc cần làm của học viên tại trường và phiên bản khóa học đã chọn.' : 'Deadlines appear in the learner calendar and task list for the selected school and course version.'}</p>
    </header>
    <TeachingSelector {...{ selection, branches, locale, busy }} change={changeSelection} schedule />
    {!versionId && !selection.notice && !selection.loading && !selection.error &&
      <p className="canvas-empty border-y border-border">{vi ? 'Chọn phiên bản khóa học để xem lịch' : 'Choose a course version to view its schedule'}</p>}
    {versionId && <>
      {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive p-3">
        <p role="alert" className="text-sm">{error}</p>
        <Button variant="outline" disabled={busy || loading} onClick={() => void load()}>{vi ? 'Tải lại lịch' : 'Refresh schedule'}</Button>
      </div>}
      {message && <p role="status">{message}</p>}
      {loading && <p role="status">{vi ? 'Đang tải lịch…' : 'Loading schedule…'}</p>}
      {data && !assignments.length && <p className="canvas-empty">{vi ? 'Phiên bản này chưa có bài tập để đặt hạn nộp.' : 'This version has no assignments to schedule.'}</p>}
      {(assignments.length > 0 || dirty) && <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start">
        <section className="canvas-panel grid min-w-0 grid-cols-1 gap-4 p-3 sm:p-5 xl:sticky xl:top-20 xl:order-2">
          <h2 className="font-semibold">{vi ? 'Chỉnh hạn nộp' : 'Edit deadline'}</h2>
          <p className="text-sm text-muted-foreground">{vi ? 'Giờ Việt Nam (UTC+07:00). Để trống để bỏ hạn nộp.' : 'Vietnam time (UTC+07:00). Leave blank to remove the deadline.'}</p>
          <CanvasSelect label={vi ? 'Bài tập' : 'Assignment'} value={itemKey} disabled={locked} onChange={key => void changeAssignment(key)}
            options={[{ value: '', label: vi ? 'Chọn bài tập' : 'Select assignment' }, ...assignments.map((entry, index) => ({
              value: keyOf(entry), label: `${itemLabel(entry)}${entry.blockId ? ` · ${vi ? 'Phần' : 'Part'} ${index + 1}` : ''}`,
            }))]} />
          <label className="grid min-w-0 grid-cols-1 gap-1 text-sm">{vi ? 'Hạn nộp (không bắt buộc)' : 'Deadline (optional)'}
            <input ref={dateInput} className={inputClass} type="datetime-local" min="2000-01-01T00:00" max="2100-12-31T23:59"
              disabled={!item || locked} value={due} onChange={e => { setDue(e.target.value); setMessage(''); }} />
          </label>
          {stale && <div className="grid gap-2">
            <p role="alert">{vi ? 'Hạn nộp mới nhất' : 'Latest deadline'} · {localValue(latest?.dueAt ?? null).replace('T', ' ') || (vi ? 'Không có' : 'None')}</p>
            <Button disabled={locked} variant="outline" onClick={() => void changeAssignment(itemKey)}>{vi ? 'Dùng hạn mới nhất' : 'Use latest deadline'}</Button>
          </div>}
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={!item || locked || !dirty || stale} onClick={() => void save()}>{vi ? 'Lưu lịch' : 'Save schedule'}</Button>
            {dirty && <p className="text-sm text-muted-foreground">{vi ? 'Có thay đổi chưa lưu' : 'Unsaved changes'}</p>}
          </div>
        </section>
        {data && <section className="canvas-panel min-w-0 p-3 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">{vi ? 'Lịch và chương trình' : 'Calendar and agenda'}</h2>
            <label className="hidden min-w-0 gap-1 text-sm sm:grid">{vi ? 'Tháng' : 'Month'}
              <input type="month" className={inputClass} value={month} min="2000-01" max="2100-12"
                onChange={e => { if (e.target.value && e.target.validity.valid) setMonth(e.target.value); }} />
            </label>
          </div>
          <div className="mt-4 hidden grid-cols-7 gap-px bg-border sm:grid">
            {(vi ? ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']).map(day =>
              <div key={day} className="bg-background p-2 text-xs font-medium text-muted-foreground">{day}</div>)}
            {calendar.cells.map((day, index) => day
              ? <div key={day} className="min-h-20 min-w-0 bg-background p-2 text-sm">
                <span className="font-medium">{Number(day.slice(-2))}</span>
                {dated.filter(entry => localValue(entry.dueAt).startsWith(day)).map(entry =>
                  <p key={keyOf(entry)} className="mt-1 text-xs">{localValue(entry.dueAt).slice(11, 16)} · {itemLabel(entry)}</p>)}
              </div>
              : <div key={index} className="min-h-20 bg-background" />)}
          </div>
          <h3 className="mt-5 font-medium">{vi ? 'Danh sách hạn nộp' : 'Deadline agenda'}</h3>
          {dated.length ? <ul className="mt-2 divide-y">{dated.map(entry => <li key={keyOf(entry)} className="py-3 text-sm">
            <time dateTime={entry.dueAt ?? undefined}>{localValue(entry.dueAt).replace('T', ' ')} (UTC+07:00)</time>
            <p className="text-muted-foreground">{itemLabel(entry)}</p>
          </li>)}</ul> : <p className="canvas-empty mt-3 text-sm">{vi ? 'Chưa có hạn nộp.' : 'No deadlines yet.'}</p>}
        </section>}
      </div>}
    </>}
    {guard.dialog}
  </div>;
}
