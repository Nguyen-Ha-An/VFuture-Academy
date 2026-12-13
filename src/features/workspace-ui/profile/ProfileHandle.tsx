'use client';

import Link from 'next/link';
import { routes } from '@/lib/routes';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

/**
 * The learner's @handle, shown once in the profile head meta. It follows a handle saved from the
 * public profile settings (`profile-handle-saved`) without waiting for a refresh.
 */
function useSavedHandle(handle: string | null) {
  const [visible, setVisible] = useState(handle);
  useEffect(() => setVisible(handle), [handle]);
  useEffect(() => {
    const update = (event: Event) => {
      const next = (event as CustomEvent<{ handle?: unknown }>).detail?.handle;
      if (typeof next === 'string' && next) setVisible(next);
    };
    window.addEventListener('profile-handle-saved', update);
    return () => window.removeEventListener('profile-handle-saved', update);
  }, []);
  return visible;
}

export function ProfileHandle({ handle }: { handle: string | null }) {
  const t = useTranslations('bench.profile');
  const visible = useSavedHandle(handle);
  return <>{visible ? t('handle', { handle: visible }) : t('noHandle')}</>;
}

export function ProfilePublicLink({ handle, profilePublic }: { handle: string | null; profilePublic: boolean }) {
  const t = useTranslations('bench.profile');
  const savedHandle = useSavedHandle(handle);
  const [published, setPublished] = useState(profilePublic);
  useEffect(() => setPublished(profilePublic), [profilePublic]);
  useEffect(() => {
    const update = (event: Event) => {
      const next = (event as CustomEvent<{ profilePublic?: unknown }>).detail?.profilePublic;
      if (typeof next === 'boolean') setPublished(next);
    };
    window.addEventListener('profile-visibility-saved', update);
    return () => window.removeEventListener('profile-visibility-saved', update);
  }, []);
  return published && savedHandle
    ? <Link href={routes.public.profile(savedHandle)}>{t('publicProfile')} <span aria-hidden="true">→</span></Link>
    : <span>{t('publicOff')}</span>;
}
