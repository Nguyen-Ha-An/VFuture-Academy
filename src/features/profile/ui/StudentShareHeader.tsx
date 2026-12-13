'use client';

import Link from 'next/link';
import { localeCookie } from '@/components/LocaleSwitcher';
import type { Locale } from '@/content-engine';
import './shared-record.css';

/** Public record viewers need a local language choice even without an Academy account. */
export function StudentShareHeader({ locale }: { locale: Locale }) {
  const next = locale === 'vi' ? 'en' : 'vi';
  return <header className="student-share-header">
    <Link href="/">VFuture Academy</Link>
    <button type="button" lang={next} onClick={() => {
      document.cookie = localeCookie(next, window.location.protocol === 'https:');
      window.location.reload();
    }}>{next === 'vi' ? 'Tiếng Việt' : 'English'}</button>
  </header>;
}
