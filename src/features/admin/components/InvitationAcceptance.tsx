'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/classic';
import { routes } from '@/lib/routes';
import { responseData } from './member-admin-ui';
import '@/features/workspace-ui/auth/entrance.css';

type State = 'ready' | 'accepting' | 'accepted' | 'failed' | 'signed-out' | 'denied' | 'unavailable';

export function InvitationAcceptance({ token, destination, canAccessAdmin }: { token: string; destination: '/app' | '/admin' | '/studio' | '/grading'; canAccessAdmin: boolean }) {
  const t = useTranslations('memberAdmin');
  const common = useTranslations('common');
  const vi = useLocale() === 'vi';
  const [state, setState] = useState<State>('ready');
  const [acceptedPath, setAcceptedPath] = useState(destination);
  const action = useRef<HTMLAnchorElement>(null);
  useEffect(() => { action.current?.focus(); }, [state]);

  async function accept() {
    setState('accepting');
    try {
      const response = await fetch('/api/v1/admin/invitations/accept', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      });
      if (response.status === 401) {
        setState('signed-out');
        return;
      }
      if (response.status === 403 || response.status === 404) {
        setState(response.status === 403 ? 'denied' : 'unavailable');
        return;
      }
      const result = await responseData<{ accepted: true; branchId: string; roleId?: string | null }>(response);
      setAcceptedPath(result.roleId === 'teacher' ? '/grading' : result.roleId === 'school_admin' ? '/admin' : destination);
      setState(result.accepted ? 'accepted' : 'failed');
    } catch { setState('failed'); }
  }

  const path = state === 'accepted' ? acceptedPath : destination;
  const destinationLabel = () => path === '/studio' ? common('openStudio')
    : path === '/grading' ? common('openGrading')
      : path === '/admin' || canAccessAdmin ? t('continueToAdmin') : t('continueToApp');
  const linkClass = 'inline-flex min-h-11 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground';

  return <main className="entrance-shell">
    <div className="entrance-content">
      <section className="space-y-5" aria-labelledby="invite-acceptance-title">
        <p className="text-sm font-semibold text-primary">VFuture Academy</p>
        <h1 id="invite-acceptance-title" className="font-semibold">{t('acceptInvitation')}</h1>
        {state === 'accepted' ? <>
          <p role="status">{t('invitationAccepted')}</p>
          <a ref={action} href={acceptedPath} className={linkClass}>{destinationLabel()}</a>
        </> : state === 'denied' ? <>
          <p role="alert">{t('inviteDenied')}</p>
          <a ref={action} href={routes.auth.login({ next: `/invite/${token}` })} className={linkClass}>{t('switchInviteAccount')}</a>
        </> : state === 'unavailable' ? <>
          <p role="alert">{t('inviteUnavailable')}</p>
          <a ref={action} href={destination} className={linkClass}>{destinationLabel()}</a>
        </> : state === 'signed-out' ? <>
          <p role="alert">{vi ? 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.' : 'Your session expired. Sign in again to continue.'}</p>
          <Link ref={action} href={routes.auth.login({ next: `/invite/${token}` })} className={linkClass}>{vi ? 'Đăng nhập' : 'Sign in'}</Link>
        </> : <>
          <p className="text-muted-foreground">{t('acceptInviteDescription')}</p>
          {state === 'failed' && <p role="alert" className="text-sm text-destructive">{t('inviteAcceptError')}</p>}
          <Button className="w-full" disabled={state === 'accepting'} aria-busy={state === 'accepting'} onClick={() => void accept()}>
            {state === 'accepting' ? t('acceptingInvitation') : state === 'failed' ? t('retry') : t('acceptInvitation')}
          </Button>
          {state === 'failed' && <Link href={destination} className="block py-2 text-center text-sm text-primary">{destinationLabel()}</Link>}
        </>}
      </section>
    </div>
  </main>;
}
