'use client';

import { CanvasButton } from '@/features/canvas/ui';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

export function ProjectInterestButton({
  projectId,
  initialInterested,
}: {
  projectId: string;
  initialInterested: boolean;
}) {
  const t = useTranslations('build.interest');
  const action = useTranslations('opportunities.action');
  const saving = useRef(false);
  const [interested, setInterested] = useState(initialInterested);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function update() {
    if (saving.current) return;
    saving.current = true;
    const desired = !interested;
    setPending(true);
    setMessage('');
    setFailed(false);
    try {
      const response = await fetch(`/api/v1/projects/${encodeURIComponent(projectId)}/interest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ interested: desired }),
      });
      if (!response.ok) throw new Error(`Interest update failed with status ${response.status}`);
      const envelope = await response.json() as { data?: { interested?: boolean } };
      if (typeof envelope.data?.interested !== 'boolean') throw new Error('Missing interest confirmation');
      setInterested(envelope.data.interested);
      setMessage(envelope.data.interested ? t('saved') : action('removed'));
    } catch {
      // Server and network messages are English and technical; the learner sees the localized one.
      setFailed(true);
      setMessage(t('error'));
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <div>
      <CanvasButton type="button" variant={interested ? 'secondary' : 'default'} aria-pressed={interested} aria-busy={pending} disabled={pending} onClick={update}>
        {pending ? t('saving') : interested ? t('added') : t('add')}
      </CanvasButton>
      <p role="status" aria-live="polite" data-tone={failed ? 'fault' : undefined}>{message}</p>
      {failed && <CanvasButton type="button" variant="secondary" onClick={update}>{action('retry')}</CanvasButton>}
    </div>
  );
}
