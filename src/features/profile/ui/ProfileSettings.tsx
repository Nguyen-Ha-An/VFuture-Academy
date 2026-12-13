'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

import type { ProfileSettings as ProfileSettingsValue } from '@/features/profile/service';
import { useSupportUnsaved } from '@/features/workspace-ui/support/useSupportUnsaved';
import { Card, Notice } from '@/features/workspace-ui/ui/primitives';
import { CanvasButton, CanvasTextInput, CanvasCheckbox } from '@/features/canvas/ui';
import { handlePrefix, handleSuffix } from '@/lib/profile-handle';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/** Keep the two drafts independent when a confirmed write refreshes the account tray. */
export function ProfileSettings({ initial }: { initial: ProfileSettingsValue }) {
  const router = useRouter();
  const t = useTranslations('profile.settings');
  const prefix = handlePrefix(initial.handle);
  const [handle, setHandle] = useState(handleSuffix(initial.handle));
  const [savedHandle, setSavedHandle] = useState(handleSuffix(initial.handle));
  const [savedPublic, setSavedPublic] = useState(initial.profilePublic);
  const [profilePublic, setProfilePublic] = useState(initial.profilePublic);
  const [handleState, setHandleState] = useState<SaveState>('idle');
  const [handleError, setHandleError] = useState<'taken' | 'rateLimited' | 'generic' | null>(null);
  const [visibilityState, setVisibilityState] = useState<SaveState>('idle');
  useSupportUnsaved(handle !== savedHandle || profilePublic !== savedPublic, t('unsavedConfirm'));

  async function saveHandle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setHandleState('saving');
    setHandleError(null);
    try {
      const response = await fetch('/api/v1/profile/handle', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ handle: prefix + handle }),
      });
      if (response.ok) {
        const result = await response.json();
        if (result?.data?.handle !== prefix + handle) throw new Error('Handle update was not confirmed');
        setSavedHandle(handle);
        setHandleState('saved');
        window.dispatchEvent(new CustomEvent('profile-handle-saved', { detail: { handle: prefix + handle } }));
        router.refresh();
        return;
      }
      setHandleError(response.status === 409 ? 'taken' : response.status === 429 ? 'rateLimited' : 'generic');
      setHandleState('error');
    } catch {
      setHandleError('generic');
      setHandleState('error');
    }
  }

  async function saveVisibility(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setVisibilityState('saving');
    try {
      const response = await fetch('/api/v1/profile/public', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ profilePublic }),
      });
      if (!response.ok || (await response.json())?.data?.profilePublic !== profilePublic) {
        setVisibilityState('error');
        return;
      }
      setSavedPublic(profilePublic);
      setVisibilityState('saved');
      window.dispatchEvent(new CustomEvent('profile-visibility-saved', { detail: { profilePublic } }));
      router.refresh();
    } catch {
      setVisibilityState('error');
    }
  }

  function handleMessage() {
    if (handleError === 'taken') return t('handleTaken');
    if (handleError === 'rateLimited') return t('handleRateLimited');
    return handleState === 'error' ? t('error') : t('saved');
  }

  const status = (state: SaveState, message: string) => state === 'saved'
    ? <Notice label={t('statusLabel')}>{message}</Notice>
    : state === 'error' ? <Notice tone="fault" label={t('errorLabel')}>{message}</Notice> : null;

  return (
    <Card title={t('title')} titleId="profile-settings-heading" focusableTitle className="canvas-panel vf-l-settings">
      <p className="vf-l-prose vf-l-muted">{t('description')}</p>
      <div className="vf-l-settings-forms">
        <form onSubmit={saveHandle} className="vf-l-settings-form">
          <p className="vf-meta" id="profile-handle-prefix">{prefix}</p>
          <CanvasTextInput
            label={t('handleLabel')}
            id="profile-handle"
            value={handle}
            disabled={handleState === 'saving'}
            onChange={(value) => {
              setHandle(value);
              setHandleState('idle');
              setHandleError(null);
            }}
            minLength={3}
            maxLength={32}
            pattern="[a-z0-9][a-z0-9_\-]{2,31}"
            aria-describedby="profile-handle-prefix profile-handle-hint profile-handle-status"
            aria-invalid={handleState === 'error'}
            messages={handleState === 'error' ? [{ type: 'error', text: t('errorLabel') }] : []}
            required
            autoComplete="off"
          />
          <p id="profile-handle-hint" className="vf-meta">{t('handleHint')}</p>
          <div className="vf-l-settings-actions">
            <CanvasButton type="submit" disabled={handleState === 'saving' || handle === savedHandle}>{handleState === 'saving' ? t('saving') : t('save')}</CanvasButton>
          </div>
          <div id="profile-handle-status" aria-live="polite">{status(handleState, handleMessage())}</div>
        </form>
        <form onSubmit={saveVisibility} className="vf-l-settings-form">
          <span className="vf-label">{t('visibilityTitle')}</span>
          <CanvasCheckbox
              label={t('visibilityLabel')}
              id="profile-public"
              type="checkbox"
              checked={profilePublic}
              disabled={visibilityState === 'saving'}
              onChange={(value) => { setProfilePublic(value); setVisibilityState('idle'); }}
              aria-describedby="profile-public-hint"
          />
          <p id="profile-public-hint" className="vf-meta">{t('visibilityHint')}</p>
          <div className="vf-l-settings-actions">
            <CanvasButton type="submit" disabled={visibilityState === 'saving' || profilePublic === savedPublic}>{visibilityState === 'saving' ? t('saving') : t('save')}</CanvasButton>
          </div>
          <div aria-live="polite">{status(visibilityState, visibilityState === 'error' ? t('error') : t('saved'))}</div>
        </form>
      </div>
    </Card>
  );
}
