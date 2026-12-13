'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MenuButton, MobileNavigationDrawer } from '@/components/ShellPrimitives';
import { AccountTray, ACCOUNT_TRAY_ID, useAccountTrayController } from '@/features/canvas/ui/AccountTray';
import { routes } from '@/lib/routes';
import { useSectionShortcuts } from '@/features/workspace-ui/learner/BenchBar';
import { learnerDestinations, learnerSection } from '@/features/learner/destinations';
import { requestLearnerNavigation } from '@/features/learner/guarded-navigation';
import { LearnerCommandMenu } from '@/features/workspace-ui/learner/command/LearnerCommandMenu';
import type { WorkspaceTheme } from '@/features/workspace-ui/theme';
import { WorkspaceSurface } from '@/features/workspace-ui/ui/WorkspaceSurface';
import { CanvasProvider } from '@/features/canvas/ui/CanvasProvider';
import { CoursesTray, COURSES_TRAY_ID } from '@/features/canvas/ui/CoursesTray';
import { GlobalNavigation } from '@/features/canvas/ui/GlobalNavigation';
import '@/features/workspace-ui/learner/learner.css';
import '@/features/canvas/canvas.css';

export function AppShell({ children, canAccessStudio = false, studioDestination, gradingDestination, adminDestination, userName, initials, handle, theme = 'system', nonce }: { children: React.ReactNode; canAccessStudio?: boolean; studioDestination?: string | null; gradingDestination?: string | null; adminDestination?: string | null; userName?: string; initials?: string; handle?: string; theme?: WorkspaceTheme; nonce?: string }) {
  const learner = useTranslations('learner');
  const t = useTranslations('learner.focus');
  const common = useTranslations('common');
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const account = useAccountTrayController(menuButtonRef);
  const accountHandoff = useRef<string | null>(null);
  const coursesHandoff = useRef<string | null>(null);
  const [coursesOpen, setCoursesOpen] = useState(false);
  const coursesTrigger = useRef<HTMLElement | null>(null);
  const openCourses = (event: React.SyntheticEvent<unknown>) => { coursesTrigger.current = event.currentTarget instanceof HTMLElement ? event.currentTarget : null; account.setOpen(false); setCoursesOpen(true); };
  const restoreCoursesFocus = useCallback(() => { const candidates = [coursesTrigger.current, menuButtonRef.current, ...document.querySelectorAll<HTMLElement>(`button[aria-controls="${COURSES_TRAY_ID}"]`)]; candidates.find(element => element?.isConnected && !element.closest('[hidden], [inert], [aria-hidden="true"]') && element.getClientRects().length > 0)?.focus({ preventScroll: true }); }, []);
  const locale = useLocale();
  const navigation = useMemo(() => learnerDestinations(locale), [locale]);
  const drawerLink = useRef<{ path: string; href: string } | null>(null);
  useEffect(() => {
    setDrawerOpen(false);
    const main = document.getElementById('learner-main');
    if (!main) return;
    let focused = false;
    // Route changes move focus to the page h1 (or the hash target) once it has rendered; the
    // observer only waits for streamed content and stops after the first focus.
    const observer = new MutationObserver(() => updateDestination());
    const updateDestination = () => {
      if (focused) return;
      const heading = main.querySelector<HTMLElement>('h1');
      let hash = '';
      try { hash = decodeURIComponent(window.location.hash.slice(1)); } catch { /* Ignore malformed hash. */ }
      const target = hash ? document.getElementById(hash) : heading;
      if (!target || !main.contains(target)) return;
      // Focusability belongs to rendered markup, not a pre-hydration DOM mutation.
      const focusable = 'a[href], button, input, select, textarea, [tabindex]';
      const focusTarget = target.matches(focusable) ? target : heading?.matches(focusable) ? heading : main;
      focusTarget.focus({ preventScroll: true });
      if (hash) target.scrollIntoView?.({ block: 'start' });
      focused = true;
      observer.disconnect();
    };
    const onHashChange = () => { focused = false; updateDestination(); };
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    updateDestination();
    window.addEventListener('hashchange', onHashChange);
    return () => { observer.disconnect(); window.removeEventListener('hashchange', onHashChange); };
  }, [pathname]);

  const accountProps = { studioDestination: studioDestination ?? (canAccessStudio ? routes.studio.dashboard() : null), gradingDestination, adminDestination, userName, initials, handle };
  const isFocusRoute = /^\/app\/courses\/[^/]+\/items\/[^/]+(?:\/notebook)?$/.test(pathname);
  // The frame (learner.css): home draws the full-width trace, focus routes own their frame, the rest share the column.
  const layout = isFocusRoute ? 'focus' : pathname.startsWith('/app/courses/') ? 'course' : pathname === routes.learner.dashboard() ? 'home' : undefined;
  const section = learnerSection(pathname);
  const title = section === 'profile'
    ? t(pathname === routes.learner.leaderboard() ? 'leaderboard' : 'profile')
    : navigation.find(item => item.key === section)?.label ?? common('brand');

  const navigate = useCallback((href: string, returnFocus?: HTMLElement | null) => {
    const from = window.location.href;
    if (new URL(href, from).href === from) {
      document.getElementById('learner-main')?.focus();
      return;
    }
    void requestLearnerNavigation().then(allowed => {
      if (window.location.href !== from) return;
      if (allowed) router.push(href);
      else returnFocus?.focus({ preventScroll: true });
    });
  }, [router]);

  function follow(event: React.SyntheticEvent<unknown>, href: string) {
    const mouse = event as React.MouseEvent;
    if (event.defaultPrevented || mouse.button > 0 || mouse.metaKey || mouse.ctrlKey || mouse.altKey || mouse.shiftKey) return;
    event.preventDefault();
    if (!drawerOpen) {
      navigate(href, event.currentTarget instanceof HTMLElement ? event.currentTarget : null);
      return;
    }
    drawerLink.current ??= { path: pathname, href };
    setDrawerOpen(false);
  }
  useSectionShortcuts(navigation, navigate);
  return <CanvasProvider theme={theme} nonce={nonce}><WorkspaceSurface theme={theme} density="comfortable" className="vf-learner-refined vf-canvas">
    <div inert={drawerOpen || undefined} className="min-h-dvh canvas-learner-body">
      <a href="#learner-main" className="vf-l-skip">{learner('skipToContent')}</a>
      <GlobalNavigation onNavigateRequest={follow} studio={accountProps.studioDestination} grading={gradingDestination} admin={adminDestination} onCourses={openCourses} coursesOpen={coursesOpen} coursesControls={COURSES_TRAY_ID} onAccount={event => { setCoursesOpen(false); account.onAccount(event); }} accountOpen={account.open} accountControls={ACCOUNT_TRAY_ID} />
      <CanvasLearnerHeader title={title} menuButton={<MenuButton ref={menuButtonRef} className="md:hidden" controls="learner-mobile-navigation" expanded={drawerOpen} onClick={() => { setCoursesOpen(false); account.setOpen(false); setDrawerOpen(true); }} />} search={<LearnerCommandMenu onOpenAccount={account.openAfterClose} destinations={{ studio: accountProps.studioDestination, grading: gradingDestination, admin: adminDestination }} />} />
      <MobileNavigationDrawer id="learner-mobile-navigation" open={drawerOpen} onOpenChange={setDrawerOpen} title={common('learnerNavigation')} returnFocusRef={menuButtonRef} themeClassName="vf-learner-refined" closeAt="(min-width: 48rem)" onAfterClose={() => {
        const pending = drawerLink.current;
        drawerLink.current = null;
        if (pending?.path === pathname) {
          queueMicrotask(() => navigate(pending.href, menuButtonRef.current));
          return true;
        }
        const coursePath = coursesHandoff.current;
        coursesHandoff.current = null;
        if (coursePath === pathname) { coursesTrigger.current = menuButtonRef.current; requestAnimationFrame(() => setCoursesOpen(true)); return true; }
        const requestedPath = accountHandoff.current;
        accountHandoff.current = null;
        if (requestedPath !== pathname) return false;
        account.openAfterClose(menuButtonRef.current);
        return true;
      }}>
        <GlobalNavigation onNavigateRequest={follow} studio={accountProps.studioDestination} grading={gradingDestination} admin={adminDestination} mobile onCourses={() => { coursesHandoff.current = pathname; setDrawerOpen(false); }} coursesOpen={coursesOpen} coursesControls={COURSES_TRAY_ID} onAccount={() => { accountHandoff.current = pathname; setDrawerOpen(false); }} accountOpen={account.open} accountControls={ACCOUNT_TRAY_ID} />
      </MobileNavigationDrawer>
      <main id="learner-main" tabIndex={-1} className="vf-l-main" data-layout={layout}>
        {children}
      </main>
    </div>
    <CoursesTray open={coursesOpen} onOpenChange={setCoursesOpen} restoreFocus={restoreCoursesFocus} />
    <AccountTray open={account.open} onOpenChange={account.setOpen} restoreFocus={account.restoreFocus} identity={{ name: userName, initials, handle }} theme={theme} />
  </WorkspaceSurface></CanvasProvider>;
}

function CanvasLearnerHeader({ title, menuButton, search }: { title: string; menuButton: React.ReactNode; search: React.ReactNode }) {
  return <header className="canvas-learner-header">{menuButton}<span className="canvas-learner-header-title">{title}</span><div className="canvas-learner-header-actions">{search}</div></header>;
}
