'use client';

import { staffFetch } from '@/features/workspace/staff-fetch';
import { useEffect, useState } from 'react';
import { readApiData, workspaceErrorMessage } from '@/features/studio/ui/client';
import type { BranchOption } from './types';

export type TeachingVersion = { courseId: string; courseTitle: string; courseVersionId: string; version: number | null };
export type TeachingOptions = { courses: { id: string; title: string }[]; versions: TeachingVersion[] };
type Operation = 'announcement' | 'schedule';
const empty: TeachingOptions = { courses: [], versions: [] };

type Selection = { branchId: string; courseId: string; versionId: string; invalid?: boolean };
const blank: Selection = { branchId: '', courseId: '', versionId: '' };

function initialSelection(branches: BranchOption[]): Selection {
  const query = new URLSearchParams(window.location.search);
  const branchId = query.get('branchId') ?? (branches.length === 1 ? branches[0].id : '');
  const courseId = query.get('courseId') ?? '';
  const versionId = query.get('courseVersionId') ?? '';
  const ambiguous = ['branchId', 'courseId', 'courseVersionId'].some(key =>
    query.has(key) && (!query.get(key) || query.getAll(key).length !== 1));
  if (ambiguous || !branches.some(branch => branch.id === branchId)) {
    return { ...blank, invalid: ambiguous || query.has('branchId') || !!courseId || !!versionId };
  }
  return { branchId, courseId, versionId };
}

/** Resolve links against fresh options for this school and operation. A course
 * link may open its sole version, but multiple versions require a choice. */
export function useTeachingOptions(branches: BranchOption[], locale: 'vi' | 'en', operation: Operation) {
  const [selection, setSelection] = useState(blank);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; options: TeachingOptions; error: string }>();
  const vi = locale === 'vi';
  const branchId = branches.some(branch => branch.id === selection.branchId) ? selection.branchId : '';
  const query = new URLSearchParams({ branchId, locale, operation }).toString();
  const key = JSON.stringify([query, attempt]);
  const ready = !!branchId && result?.key === key;
  const options = ready ? result.options : empty;
  const error = ready ? result.error : '';
  const loading = !!branchId && !ready;

  useEffect(() => {
    setSelection(initialSelection(branches));
    // The URL is only read at mount. Revalidation must preserve manual choices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!branchId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void staffFetch(`/api/v1/teaching/options?${query}`, { signal, cache: 'no-store' })
      .then(response => readApiData<TeachingOptions>(response))
      .then(data => {
        if (signal.aborted) return;
        if (operation === 'schedule') {
          setSelection(previous => {
            if (previous.branchId !== branchId || previous.versionId || !previous.courseId) return previous;
            const matches = data.versions.filter(version => version.courseId === previous.courseId);
            return matches.length === 1 ? { ...previous, versionId: matches[0].courseVersionId } : previous;
          });
        }
        setResult({ key, options: data, error: '' });
      })
      .catch(cause => {
        if (!signal.aborted) setResult({ key, options: empty, error: workspaceErrorMessage(cause, vi ? 'Không thể tải khóa học.' : 'Could not load courses.') });
      });
    return () => controller.abort();
  }, [branchId, key, operation, query, vi]);

  const course = options.courses.find(row => row.id === selection.courseId);
  const version = options.versions.find(row => row.courseVersionId === selection.versionId && (!selection.courseId || row.courseId === selection.courseId));
  const invalidLink = selection.invalid || (!!selection.branchId && !branchId) || (ready && !error && (
    (!!selection.courseId && !course) || (!!selection.versionId && !version) ||
    (operation === 'announcement' && !!selection.versionId && !course)
  ));
  const value = invalidLink ? '' : operation === 'announcement' ? course?.id ?? '' : version?.courseVersionId ?? '';
  const noOptions = ready && !error && !(operation === 'announcement' ? options.courses : options.versions).length;
  const notice = invalidLink
    ? vi ? 'Liên kết không còn hợp lệ. Hãy chọn lại trường và khóa học.' : 'This link is unavailable. Select a school and course to continue.'
    : ready && !error && operation === 'schedule' && course && !version
      ? vi ? 'Hãy chọn phiên bản khóa học cần chỉnh sửa.' : 'Select the course version you want to edit.'
    : noOptions
      ? vi ? 'Không có khóa học phù hợp tại trường này.' : 'No eligible courses at this school.'
      : !branches.length
        ? vi ? 'Bạn chưa được cấp quyền tại trường nào.' : 'No schools are available to you.'
        : '';
  function selectBranch(id: string) {
    if (id !== branchId) setResult(undefined);
    setSelection({ ...blank, branchId: id });
  }
  function selectCourse(id: string) {
    const selected = options.versions.find(row => row.courseVersionId === id);
    setSelection(operation === 'announcement'
      ? { ...blank, branchId, courseId: id }
      : { branchId, courseId: selected?.courseId ?? '', versionId: id });
  }
  return { branchId, value, selectBranch, selectCourse, options, loading, error, notice, noOptions, retry: () => setAttempt(n => n + 1) };
}
