'use client';

import { staffFetch } from '@/features/workspace/staff-fetch';
import { useEffect, useRef, useState } from 'react';
import { CanvasButton, CanvasCheckbox, CanvasSelect } from '@/features/canvas/ui';
import { readApiData } from '@/features/studio/ui/client';
import { useUnsavedChanges } from '@/features/studio/ui/useUnsavedChanges';
import { routes } from '@/lib/routes';
import type { TeacherSummaries, TeacherSummary } from '../teacher-summaries';

type Props = { branchId: string; locale: 'en' | 'vi'; courseId?: string };
type Assignment = Pick<TeacherSummary, 'courseId' | 'branchId' | 'revision' | 'teachers'>;
type Option = { userId: string; displayName: string; handle: string | null };
type Draft = { primary: string; assistants: string[] };

function draftFor({ teachers }: Assignment): Draft {
  return {
    primary: teachers.find(teacher => teacher.role === 'primary')?.userId ?? '',
    assistants: teachers.filter(teacher => teacher.role === 'assistant').map(teacher => teacher.userId),
  };
}

function optionLabel(person: Option) {
  return person.handle ? `${person.displayName} (@${person.handle})` : person.displayName;
}

async function readPage({ branchId, locale, courseId }: Props, page: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ branchId, locale, page: String(page), pageSize: '10' });
  if (courseId) params.set('courseId', courseId);
  return readApiData<TeacherSummaries>(await staffFetch(`/api/v1/teaching/teacher-summaries?${params}`, { signal }));
}

async function readCandidates(branchId: string, signal: AbortSignal) {
  const people = new Map<string, Option>();
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({ branchId, pageSize: '100', page: String(page) });
    const result = await readApiData<{ teachers: Option[]; hasMore: boolean }>(
      await staffFetch(`/api/v1/teaching/teacher-options?${params}`, { signal }),
    );
    for (const person of result.teachers) people.set(person.userId, person);
    if (!result.hasMore) return [...people.values()];
  }
}

export function CourseTeachersManager(props: Props) {
  // Never reuse an editor, its candidate list, or an in-flight result across schools.
  return <SchoolTeachers key={`${props.branchId}:${props.locale}:${props.courseId ?? ''}`} {...props} />;
}

function SchoolTeachers({ branchId, locale, courseId }: Props) {
  const vi = locale === 'vi';
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [list, setList] = useState<TeacherSummaries | null>(null);
  const [options, setOptions] = useState<Option[] | null>(null);
  const [candidateAttempt, setCandidateAttempt] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<Draft>({ primary: '', assistants: [] });
  const heading = useRef<HTMLHeadingElement>(null);
  const editor = useRef<HTMLHeadingElement>(null);
  const current = list?.courses.find(row => row.courseId === selected);
  const original = current && draftFor(current);
  const { primary, assistants } = draft;
  const dirty = !!original && (primary !== original.primary || assistants.length !== original.assistants.length
    || assistants.some(id => !original.assistants.includes(id)));
  const primaryLabel = vi ? 'Giáo viên chính' : 'Primary teacher';
  const assistantLabel = vi ? 'Trợ giảng' : 'Assistants';
  const unassigned = vi ? 'Chưa phân công' : 'Unassigned';
  const retry = vi ? 'Thử lại' : 'Retry';

  useEffect(() => {
    const controller = new AbortController();
    void readPage({ branchId, locale, courseId }, page, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setList(result);
      const target = result.courses.find(row => row.courseId === courseId);
      if (target) { setSelected(target.courseId); setDraft(draftFor(target)); }
    }).catch(() => {
      if (!controller.signal.aborted) setError(vi ? 'Không thể tải danh sách khóa học.' : 'Could not load courses.');
    });
    return () => controller.abort();
  }, [branchId, locale, courseId, page, attempt, vi]);

  useEffect(() => {
    if (!selected) return;
    editor.current?.focus();
    const controller = new AbortController();
    void readCandidates(branchId, controller.signal).then(people => {
      if (!controller.signal.aborted) setOptions(people);
    }).catch(() => {
      if (!controller.signal.aborted) setError(vi ? 'Không thể tải danh sách giáo viên.' : 'Could not load teachers.');
    });
    return () => controller.abort();
  }, [branchId, selected, candidateAttempt, vi]);

  async function save() {
    if (!current || !options || busy) return false;
    setError('');
    setNotice('');
    if (!primary && assistants.length) {
      setError(vi ? 'Hãy chọn giáo viên chính khi có trợ giảng.' : 'Choose a primary teacher when assistants are assigned.');
      return false;
    }
    if ([primary, ...assistants].some(id => id && !options.some(person => person.userId === id))) {
      setError(vi ? 'Hãy loại bỏ giáo viên không còn đủ điều kiện trước khi lưu.' : 'Remove teachers who are no longer eligible before saving.');
      return false;
    }
    setBusy(true);
    try {
      const response = await staffFetch(`/api/v1/teaching/courses/${encodeURIComponent(selected)}/teachers?${new URLSearchParams({ branchId })}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branchId, expectedRevision: current.revision, teachers: primary
          ? [{ userId: primary, role: 'primary' }, ...assistants.map(userId => ({ userId, role: 'assistant' }))]
          : [] }),
      });
      const conflict = response.status === 409;
      const updated = conflict
        ? (await readPage({ branchId, locale, courseId: selected }, 1)).courses[0]
        : await readApiData<Assignment>(response);
      if (!updated || updated.courseId !== selected || updated.branchId !== branchId) throw new Error('Invalid assignment scope');
      setList(previous => previous && ({
        ...previous, courses: previous.courses.map(row => row.courseId === selected ? { ...row, ...updated } : row),
      }));
      setDraft(draftFor(updated));
      if (conflict) {
        setNotice(vi ? 'Phân công đã thay đổi. Đã tải lại bản mới nhất. Hãy kiểm tra trước khi lưu.' : 'Assignments changed. The latest version has been loaded. Review before saving again.');
        setOptions(null);
        setCandidateAttempt(value => value + 1);
      } else {
        setNotice(vi ? 'Đã lưu phân công.' : 'Assignments saved.');
      }
      return !conflict;
    } catch {
      setError(vi ? 'Không thể lưu hoặc tải lại phân công. Vui lòng thử lại.' : 'Could not save or reload assignments. Please try again.');
      return false;
    } finally { setBusy(false); }
  }

  const guard = useUnsavedChanges(dirty || busy, save);
  async function switchTo(row?: TeacherSummary, nextPage = page) {
    if (busy || (dirty && !(await guard.requestLeave()))) return;
    setError('');
    setNotice('');
    setOptions(null);
    setSelected(row?.courseId ?? '');
    if (row) setDraft(draftFor(row));
    if (page !== nextPage) { setList(null); setPage(nextPage); heading.current?.focus(); }
    else if (!row) document.getElementById(`edit-teachers-${selected}`)?.focus();
  }

  const ineligible = current?.teachers.filter(teacher => !options?.some(option => option.userId === teacher.userId)) ?? [];
  const inactiveLabel = (name: string) => `${name} (${vi ? 'không còn đủ điều kiện' : 'no longer eligible'})`;
  function changeDraft(next: Draft) {
    setError('');
    setNotice('');
    setDraft(next);
  }
  function toggleAssistant(id: string, checked: boolean) {
    changeDraft({ primary, assistants: checked ? [...assistants, id] : assistants.filter(other => other !== id) });
  }

  return <section className="min-w-0 space-y-4 [overflow-wrap:anywhere]" aria-labelledby="course-teachers-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 ref={heading} tabIndex={-1} id="course-teachers-heading" className="text-lg font-semibold">{vi ? 'Khóa học và giáo viên' : 'Courses & teachers'}</h2>
      {courseId && <CanvasButton variant="outline" disabled={busy} href={routes.admin.branch(branchId, { tab: 'courses' })}>{vi ? 'Tất cả khóa học' : 'All courses'}</CanvasButton>}
    </div>
    {!list && (error ? <div className="space-y-2">
      <p role="alert">{error}</p>
      <CanvasButton variant="outline" onClick={() => { setError(''); setAttempt(value => value + 1); }}>{retry}</CanvasButton>
    </div> : <p role="status">{vi ? 'Đang tải…' : 'Loading…'}</p>)}
    {list && !list.courses.length && <p>{vi ? 'Không có khóa học phù hợp.' : 'No accessible courses.'}</p>}
    {list && <ul className="divide-y divide-border border-y border-border">{list.courses.map(row => {
      const active = selected === row.courseId;
      const lead = row.teachers.find(person => person.role === 'primary');
      const others = row.teachers.filter(person => person.role === 'assistant');
      return <li key={row.courseId} className="min-w-0 py-4">
        <div className="grid min-w-0 items-center gap-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div>
            <h3 id={`teacher-course-${row.courseId}`} className="text-base font-semibold">{row.title}</h3>
            <p className="text-xs text-muted-foreground">{row.courseId}</p>
          </div>
          <div><p className="text-xs text-muted-foreground">{primaryLabel}</p>{lead?.displayName || unassigned}</div>
          <div><p className="text-xs text-muted-foreground">{assistantLabel}</p>{others.map(person => person.displayName).join(', ') || '—'}</div>
          <div><CanvasButton id={`edit-teachers-${row.courseId}`} aria-describedby={`teacher-course-${row.courseId}`} aria-expanded={active} variant="outline" disabled={busy}
            onClick={() => void switchTo(active ? undefined : row)}>{active ? (vi ? 'Đóng' : 'Close') : (vi ? 'Chỉnh sửa' : 'Edit')}</CanvasButton></div>
        </div>
        {active && <section className="mt-4 min-w-0 space-y-4 rounded-md border border-border bg-card p-3 sm:p-5" aria-labelledby="edit-teachers-heading">
          <h3 ref={editor} tabIndex={-1} className="font-semibold" id="edit-teachers-heading">{vi ? 'Phân công cho' : 'Assign teachers for'} {row.title}</h3>
          {!options && !error && <p role="status">{vi ? 'Đang tải giáo viên…' : 'Loading teachers…'}</p>}
          {!options && error && <CanvasButton variant="outline" onClick={() => { setError(''); setCandidateAttempt(value => value + 1); }}>{retry}</CanvasButton>}
          {options && <>
            {!options.length && <p>{vi ? 'Trường chưa có giáo viên đủ điều kiện.' : 'No eligible teachers at this school.'}</p>}
            <div className="max-w-lg"><CanvasSelect label={primaryLabel} value={primary} disabled={busy} onChange={value => {
              changeDraft({ primary: value, assistants: assistants.filter(id => id !== value) });
            }} options={[
              { value: '', label: unassigned },
              ...ineligible.filter(person => person.userId === primary).map(person => ({ value: person.userId, label: inactiveLabel(person.displayName), disabled: true })),
              ...options.map(person => ({ value: person.userId, label: optionLabel(person) })),
            ]} /></div>
            <fieldset className="min-w-0 space-y-2">
              <legend className="text-sm font-semibold">{assistantLabel}</legend>
              {ineligible.filter(person => assistants.includes(person.userId)).map(person =>
                <div key={person.userId}><CanvasCheckbox label={inactiveLabel(person.displayName)} checked disabled={busy} onChange={() => toggleAssistant(person.userId, false)} /></div>)}
              <div className="grid max-h-64 gap-2 overflow-y-auto p-1 md:grid-cols-2">
                {options.filter(person => person.userId !== primary).map(person =>
                  <div key={person.userId}><CanvasCheckbox label={optionLabel(person)} checked={assistants.includes(person.userId)}
                    disabled={busy || (assistants.length >= 99 && !assistants.includes(person.userId))}
                    onChange={checked => toggleAssistant(person.userId, checked)} /></div>)}
              </div>
            </fieldset>
          </>}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          {notice && <p className="text-sm font-medium" role="status">{notice}</p>}
          <div className="flex flex-wrap gap-2">
            <CanvasButton disabled={busy || !options} onClick={() => void save()}>{busy ? (vi ? 'Đang lưu…' : 'Saving…') : (vi ? 'Lưu phân công' : 'Save assignments')}</CanvasButton>
            <CanvasButton variant="outline" disabled={busy} onClick={() => void switchTo()}>{vi ? 'Hủy' : 'Cancel'}</CanvasButton>
            <CanvasButton variant="ghost" disabled={busy || !options || (!primary && !assistants.length)}
              onClick={() => changeDraft({ primary: '', assistants: [] })}>
              {vi ? 'Xóa phân công' : 'Clear assignments'}
            </CanvasButton>
          </div>
        </section>}
      </li>;
    })}</ul>}
    {list && (page > 1 || list.hasMore) && <nav aria-label={vi ? 'Trang khóa học' : 'Course pages'} className="flex flex-wrap items-center gap-3">
      <CanvasButton variant="outline" disabled={busy || page === 1} onClick={() => void switchTo(undefined, page - 1)}>{vi ? 'Trước' : 'Previous'}</CanvasButton>
      <span className="text-sm tabular-nums">{vi ? 'Trang' : 'Page'} {page}</span>
      <CanvasButton variant="outline" disabled={busy || !list.hasMore} onClick={() => void switchTo(undefined, page + 1)}>{vi ? 'Tiếp' : 'Next'}</CanvasButton>
    </nav>}
    {guard.dialog}
  </section>;
}
