'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTransition } from 'react';

/** A missing secondary read must not look like a private profile or an unassigned school. */
export function ProfileReadFailure({ label }: { label: string }) {
  const t = useTranslations('bench.shared');
  const router = useRouter();
  const [pending, start] = useTransition();
  return <span className="inline-flex flex-wrap items-center gap-2">
    <span role="status">{t('unavailable', { label })}</span>
    <button type="button" className="vf-btn" disabled={pending} aria-busy={pending}
      onClick={() => start(() => router.refresh())}>{t('retry')}</button>
  </span>;
}
