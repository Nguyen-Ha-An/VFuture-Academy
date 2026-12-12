"use client";

import { createPortal } from "react-dom";
import { useScopeChange } from "@/features/workspace/useScopeChange";
import type { ScopeChange } from "@/features/workspace/useScopeChange";
import { ScopeSwitchingOverlay } from "@/features/admin/components/AdminScopeSelector";
import { useWorkspaceSurfaceTheme } from "@/components/ui/workspace-surface-context";
import { usePathname, useRouter } from "next/navigation";
import { requestNavigation } from "@/lib/navigation-guard";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import { SidebarInset, SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import type { StaffChrome } from "@/features/staff-ui/types";
import { StaffTitleContext } from "@/features/workspace/ui/StaffTitleContext";
import { workspaceThemeAttribute } from "@/features/workspace-ui/theme";
import { scopeKey, type AdminScope, type AdminScopeOption } from "@/lib/admin-scope";
import type { Permission } from "@/lib/permissions";
import { cn } from "@/lib/ui-cn";
import type { WorkspaceEntries } from "@/lib/workspace-navigation";
import type { StaffWorkspace } from "@/lib/workspaces";
import { isCourseEditorRoute, isCourseWorkspacePage, useStaffNavigation } from "../navigation";
import { StaffSidebar } from "./StaffSidebar";
import { StaffTopBar } from "./StaffTopBar";
import { CanvasProvider } from "@/features/canvas/ui/CanvasProvider";
import { Tray } from "@instructure/ui-tray/v11_7";
import { GlobalNavigation } from "@/features/canvas/ui/GlobalNavigation";
import { AccountTray, ACCOUNT_TRAY_ID, useAccountTrayController } from "@/features/canvas/ui/AccountTray";
import { CoursesTray, COURSES_TRAY_ID } from "@/features/canvas/ui/CoursesTray";
import "../staff-tokens.css";
import "../shell.css";
import "@/features/canvas/canvas.css";

export type StaffWorkspaceShellProps = {
  workspace: StaffWorkspace;
  chrome: StaffChrome;
  permissions: Permission[];
  scopeOptions?: AdminScopeOption[];
  activeScope?: AdminScope;
  entries: WorkspaceEntries;
  children: ReactNode;
  nonce?: string;
};

// The rail owns global navigation. Workspace links and school selection live in the banner.
export function StaffWorkspaceShell({ workspace, chrome, permissions, scopeOptions, activeScope, entries, children, nonce }: StaffWorkspaceShellProps) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const common = useTranslations("common");
  const navigation = useStaffNavigation(workspace, permissions);
  const mainId = `${workspace}-main`;
  const reviewWorkbench = workspace === 'studio' && /^\/studio\/reviews\/[^/]+\/?$/.test(pathname);
  const editor = isCourseEditorRoute(workspace, pathname) || workspace === "grading" && /^\/grading\/(assignments|exams)\/[^/]+/.test(pathname);
  const courseWorkspace = isCourseWorkspacePage(workspace, pathname);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const account = useAccountTrayController(triggerRef);
  const [coursesOpen, setCoursesOpen] = useState(false);
  const coursesTrigger = useRef<HTMLElement | null>(null);
  const openCourses = useCallback((event: SyntheticEvent<unknown>) => {
    coursesTrigger.current = event.currentTarget instanceof HTMLElement ? event.currentTarget : triggerRef.current;
    setCoursesOpen(true);
  }, []);
  const restoreCoursesFocus = useCallback(() => {
    const selector = `button[aria-controls="${COURSES_TRAY_ID}"]`;
    const candidates = [coursesTrigger.current?.matches(selector) ? coursesTrigger.current : null, ...document.querySelectorAll<HTMLElement>(selector), triggerRef.current];
    candidates.find(element => element?.isConnected && !element.closest('[inert], [hidden], [aria-hidden="true"]') && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden')?.focus({ preventScroll: true });
  }, []);
  const { openAfterClose } = account;
  const drawerHandoff = useRef<{ kind: 'account'; identity: string } | { kind: 'courses'; identity: string } | { kind: 'navigation'; identity: string; href: string; token: number } | null>(null);
  const navigationToken = useRef(0);
  const scopeIdentity = workspace + ':' + (activeScope ? scopeKey(activeScope) : 'none') + ':' + pathname;
  const latestScopeIdentity = useRef(scopeIdentity);
  latestScopeIdentity.current = scopeIdentity;
  const scopeLease = useRef<string | null>(null);
  const handoffFrame = useRef<number | null>(null);
  const drawerVisible = useRef(false);
  const live = useRef(true);
  const isScopeCurrent = useCallback(() => live.current && scopeLease.current === latestScopeIdentity.current, []);
  const scopeState = useScopeChange(workspace, { active: activeScope ?? { kind: 'central' }, isCurrent: isScopeCurrent });
  const requestScope = (next: string) => {
    if (!activeScope || scopeState.pending || scopeKey(activeScope) === next
      || !scopeOptions?.some(option => scopeKey(option.scope) === next)) return;
    scopeLease.current = latestScopeIdentity.current;
    void scopeState.changeScope(next);
  };
  useEffect(() => {
    live.current = true;
    setCoursesOpen(false);
    return () => {
      live.current = false;
      scopeLease.current = null;
      navigationToken.current += 1;
      drawerHandoff.current = null;
      if (handoffFrame.current !== null) cancelAnimationFrame(handoffFrame.current);
    };
  }, [scopeIdentity]);
  const navigateAfterClose = useCallback(async (action: { identity: string; href: string; token: number }) => {
    const current = () => live.current && action.identity === latestScopeIdentity.current && action.token === navigationToken.current;
    if (!current()) return;
    if (await requestNavigation() && current()) router.push(action.href);
  }, [router]);
  const requestWorkspaceNavigation = useCallback((href: string, closeOverlay?: () => void) => {
    if (scopeState.pending || drawerHandoff.current) return;
    const action = { kind: 'navigation' as const, identity: latestScopeIdentity.current, href, token: ++navigationToken.current };
    if (closeOverlay) { drawerHandoff.current = action; closeOverlay(); }
    else void navigateAfterClose(action);
  }, [scopeState.pending, navigateAfterClose]);
  const drawerOpened = useCallback(() => {
    navigationToken.current += 1;
    drawerHandoff.current = null;
    if (handoffFrame.current !== null) cancelAnimationFrame(handoffFrame.current);
  }, []);
  const finishDrawerHandoff = useCallback(() => {
    const action = drawerHandoff.current;
    drawerHandoff.current = null;
    if (!action || action.identity !== latestScopeIdentity.current || !live.current) return;
    if (action.kind === 'account') { openAfterClose(triggerRef.current); return; }
    // Native onExited runs before portal removal. Release its focus trap
    // before showing a courses tray or a dirty-work confirmation.
    handoffFrame.current = requestAnimationFrame(() => {
      handoffFrame.current = null;
      if (action.identity !== latestScopeIdentity.current || !live.current || drawerVisible.current) return;
      if (action.kind === 'courses') {
        coursesTrigger.current = triggerRef.current;
        setCoursesOpen(true);
      } else {
        triggerRef.current?.focus({ preventScroll: true });
        void navigateAfterClose(action);
      }
    });
  }, [openAfterClose, navigateAfterClose]);

  // Same registration contract as StaffShell: a page names its record for the last crumb.
  const [recordTitle, setRecordTitle] = useState<{ pathname: string; title: string; token: object } | null>(null);
  const registerTitle = useCallback((title: string) => {
    const token = {};
    setRecordTitle({ pathname, title, token });
    return () => setRecordTitle((current) => (current?.token === token ? null : current));
  }, [pathname]);

  if (reviewWorkbench) return <CanvasProvider theme={chrome.theme} nonce={nonce}>
    <StaffTitleContext.Provider value={registerTitle}>
      <div className="vf-staff vf-canvas canvas-review-shell" data-workspace={workspace} data-staff-scope={activeScope ? scopeKey(activeScope) : undefined} data-theme={workspaceThemeAttribute(chrome.theme)}>
        <main id={mainId} tabIndex={-1} className="min-w-0 outline-none">{children}</main>
      </div>
    </StaffTitleContext.Provider>
  </CanvasProvider>;

  return (
    <CanvasProvider theme={chrome.theme} nonce={nonce}><StaffTitleContext.Provider value={registerTitle}>
      <SidebarProvider open={false} keyboardShortcut={false}
        className="vf-staff vf-canvas bg-background text-foreground"
        data-theme={workspaceThemeAttribute(chrome.theme)}
        data-workspace={workspace} data-staff-scope={activeScope ? scopeKey(activeScope) : undefined}
        inert={scopeState.switching || undefined}
      >
        <a
          href={`#${mainId}`}
          className="fixed left-4 top-3 z-[70] -translate-y-20 rounded-md bg-primary px-4 py-2.5 text-sm font-medium leading-[1.4] text-primary-foreground outline-none focus:translate-y-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {common("skipToContent")}
        </a>
        <GlobalNavigation studio={entries.studio} grading={entries.grading} admin={entries.admin} onAccount={account.onAccount} accountOpen={account.open} accountControls={ACCOUNT_TRAY_ID} onCourses={openCourses} coursesOpen={coursesOpen} coursesControls={COURSES_TRAY_ID} />
        <StaffDrawer label={navigation.label} visibilityRef={drawerVisible} onOpened={drawerOpened} onClosed={finishDrawerHandoff} navigation={<StaffSidebar
          navigation={navigation}
          entries={entries}
          onAccount={() => { if (!scopeState.pending) drawerHandoff.current = { kind: 'account', identity: latestScopeIdentity.current }; }}
          accountOpen={account.open}
          onCourses={() => { if (!scopeState.pending) drawerHandoff.current = { kind: 'courses', identity: latestScopeIdentity.current }; }}
          coursesOpen={coursesOpen}
          onNavigateRequest={requestWorkspaceNavigation}
        />}>
        <SidebarInset className={cn(courseWorkspace && "vf-staff-course-editor")} data-editor={editor ? "" : undefined}>
          <header className="staff-banner">
            <StaffTopBar
              workspace={workspace}
              permissions={permissions}
              entries={entries}
              activeScope={activeScope}
              scopeOptions={scopeOptions}
              onNavigate={requestWorkspaceNavigation}
              scopeState={scopeState}
              requestScope={requestScope}
              pathname={pathname}
              navigation={navigation}
              currentTitle={recordTitle?.pathname === pathname ? recordTitle.title : undefined}
              triggerRef={triggerRef}
            />
          </header>
          <main
            id={mainId}
            tabIndex={-1}
            className={cn(
              "min-w-0 flex-1 outline-none",
              editor ? "px-3 py-3 sm:px-4 lg:px-6" : "w-full p-4 md:p-6",
            )}
          >
            {children}
          </main>
        </SidebarInset>
        </StaffDrawer>
        <AccountTray open={account.open} onOpenChange={account.setOpen} restoreFocus={account.restoreFocus} identity={chrome.identity} theme={chrome.theme} />
        <CoursesTray open={coursesOpen} onOpenChange={setCoursesOpen} restoreFocus={restoreCoursesFocus} />
        <StaffScopeEffects state={scopeState} />
        <ShellRouteEffects mainId={mainId} pathname={pathname} triggerRef={triggerRef} />
      </SidebarProvider>
    </StaffTitleContext.Provider></CanvasProvider>
  );
}

/**
 * Route change: close the mobile drawer and move focus to the page's h1 (StaffShell's logic).
 * The first render is not a route change: a fresh load keeps the browser's own start (skip link
 * first in the tab order) and draws no focus ring around the heading.
 * A drawer dismissed any other way (Escape, overlay, close button) hands focus back to the
 * trigger, which the sidebar Sheet can't do itself because it isn't opened by a Dialog trigger.
 */
function ShellRouteEffects({ mainId, pathname, triggerRef }: { mainId: string; pathname: string; triggerRef: RefObject<HTMLButtonElement | null> }) {
  const { openMobile, setOpenMobile } = useSidebar();
  const openRef = useRef(openMobile);
  const navigating = useRef(false);
  // Compared by value, so StrictMode's repeated mount effect doesn't count as a navigation.
  const lastPathname = useRef(pathname);
  const headingObserver = useRef<MutationObserver | null>(null);
  useEffect(() => () => { headingObserver.current?.disconnect(); headingObserver.current = null; }, []);
  const focusHeading = useCallback(() => {
    headingObserver.current?.disconnect();
    const main = document.getElementById(mainId);
    if (!main) return;
    // A route pathname can commit before its streamed page. Observe only that
    // destination until its declared heading accepts focus, then stop entirely.
    const observer = new MutationObserver(focusDestination);
    headingObserver.current = observer;
    function focusDestination() {
      if (headingObserver.current !== observer) return;
      const heading = main?.querySelector<HTMLElement>('h1[tabindex="-1"]');
      if (!heading?.isConnected || heading.closest('[hidden], [inert], [aria-hidden="true"]')) return;
      heading.focus({ preventScroll: true });
      if (document.activeElement === heading) { observer.disconnect(); headingObserver.current = null; }
    }
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    focusDestination();
  }, [mainId]);

  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    // With the drawer open its focus trap would pull focus back, so the heading waits for the close.
    if (openRef.current) {
      navigating.current = true;
      setOpenMobile(false);
      return;
    }
    focusHeading();
  }, [pathname, focusHeading, setOpenMobile]);

  useEffect(() => {
    const wasOpen = openRef.current;
    openRef.current = openMobile;
    if (openMobile || !wasOpen) return;
    const navigated = navigating.current;
    navigating.current = false;
    const timer = window.setTimeout(() => {
      if (navigated) {
        focusHeading();
        return;
      }
      const active = document.activeElement;
      const lost = !active || active === document.body || !active.isConnected || active.closest('[data-mobile="true"]') !== null;
      if (lost) triggerRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [openMobile, focusHeading, triggerRef]);

  return null;
}

/** Only the mobile drawer needs a focus trap. Keep the page mounted on resize. */
function StaffDrawer({ label, navigation, children, onClosed, onOpened, visibilityRef }: { label: string; navigation: ReactNode; children: ReactNode; onClosed: () => void; onOpened: () => void; visibilityRef: RefObject<boolean> }) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  const visible = isMobile && openMobile;
  useEffect(() => { if (!isMobile) setOpenMobile(false); }, [isMobile, setOpenMobile]);
  visibilityRef.current = visible;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const wasVisible = useRef(visible);
  useEffect(() => { if (visible && !wasVisible.current) onOpened?.(); wasVisible.current = visible; }, [onOpened, visible]);
  return <div className="canvas-staff-drawer">
    <div ref={mountRef} className="canvas-staff-overlay-mount" data-open={visible || undefined} />
    <Tray mountNode={() => mountRef.current} label={label} open={visible} placement="start" size="small" border={false}
      themeOverride={{ widthSm: '208px', padding: '0' }} onDismiss={() => setOpenMobile(false)}
      shouldContainFocus shouldReturnFocus shouldCloseOnDocumentClick onExited={onClosed}>{navigation}</Tray>
    <div style={{ minWidth: 0 }}>{children}</div>
  </div>;
}


/** Persistent scope operation: never owned by the disposable navigation drawer. */
function StaffScopeEffects({ state }: { state: ScopeChange }) {
  const surface = useWorkspaceSurfaceTheme();
  useEffect(() => {
    if (!state.switching) return;
    const block = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if ((event.metaKey || event.ctrlKey) && ['k', 'b'].includes(event.key.toLowerCase())) event.preventDefault();
    };
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const stopTraversal = (event: Event) => {
      // App-owned replace/refresh must commit the authorized scope. Only user
      // history traversal can abandon the in-flight operation underneath it.
      if ('navigationType' in event && event.navigationType === 'traverse' && event.cancelable) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', block, true);
    window.addEventListener('keyup', block, true);
    navigation?.addEventListener('navigate', stopTraversal, true);
    return () => { window.removeEventListener('keydown', block, true); window.removeEventListener('keyup', block, true); navigation?.removeEventListener('navigate', stopTraversal, true); };
  }, [state.switching]);
  return state.switching && typeof document !== 'undefined'
    ? createPortal(<div data-canvas-surface={surface ?? undefined}><ScopeSwitchingOverlay /></div>, document.body) : null;
}
