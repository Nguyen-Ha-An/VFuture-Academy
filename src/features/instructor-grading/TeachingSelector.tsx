'use client';

import { CanvasButton, CanvasSelect } from '@/features/canvas/ui';
import type { BranchOption } from './types';
import type { useTeachingOptions } from './useTeachingOptions';

type Props = {
  selection: ReturnType<typeof useTeachingOptions>;
  branches: BranchOption[];
  locale: 'en' | 'vi';
  busy: boolean;
  schedule?: boolean;
  change: (apply: () => void) => void;
};

export function TeachingSelector({ selection, branches, locale, busy, schedule, change }: Props) {
  const vi = locale === 'vi';
  const { branchId, options, value, loading, error, notice, noOptions } = selection;
  const choices = schedule
    ? options.versions.map(version => ({
      value: version.courseVersionId,
      label: `${version.courseTitle} · ${vi ? 'Phiên bản' : 'Version'} ${version.version ?? '—'}`,
    }))
    : options.courses.map(course => ({ value: course.id, label: course.title }));
  return <>
    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
      <CanvasSelect label={vi ? 'Trường' : 'School'} disabled={busy || !branches.length} value={branchId}
        onChange={id => change(() => selection.selectBranch(id))}
        options={[{ value: '', label: vi ? 'Chọn trường' : 'Select school' }, ...branches.map(branch => ({ value: branch.id, label: branch.name }))]} />
      <CanvasSelect label={schedule ? (vi ? 'Phiên bản khóa học' : 'Course version') : (vi ? 'Khóa học' : 'Course')}
        disabled={busy || !branchId || loading || !!error || noOptions} value={value}
        onChange={id => change(() => selection.selectCourse(id))}
        options={[{ value: '', label: schedule ? (vi ? 'Chọn phiên bản' : 'Select version') : (vi ? 'Chọn khóa học' : 'Select course') }, ...choices]} />
    </div>
    {loading && <p role="status">{vi ? 'Đang tải khóa học…' : 'Loading courses…'}</p>}
    {notice && <p role="status" className="rounded-md border p-3 text-sm">{notice}</p>}
    {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive p-3">
      <p role="alert">{error}</p>
      <CanvasButton variant="outline" onClick={selection.retry}>{vi ? 'Thử lại' : 'Retry'}</CanvasButton>
    </div>}
  </>;
}
