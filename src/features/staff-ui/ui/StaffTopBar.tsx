"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type MouseEvent, type Ref } from "react";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import type { ScopeChange } from "@/features/workspace/useScopeChange";
import type { AdminScope, AdminScopeOption } from "@/lib/admin-scope";
import type { Permission } from "@/lib/permissions";
import type { WorkspaceEntries } from "@/lib/workspace-navigation";
import type { StaffWorkspace } from "@/lib/workspaces";
import { staffDestinations, type StaffNavigation, type StaffNavItem } from "../navigation";
import { WorkspaceScopeSwitcher } from "./WorkspaceScopeSwitcher";
import { StaffBreadcrumbs } from "./StaffBreadcrumbs";
import { StaffCommandMenu } from "./StaffCommandMenu";

export type StaffTopBarProps = {
  workspace: StaffWorkspace;
  permissions: Permission[];
  entries: WorkspaceEntries;
  activeScope?: AdminScope;
  scopeOptions?: AdminScopeOption[];
  scopeState: ScopeChange;
  requestScope: (next: string) => void;
  onNavigate: (href: string) => void;
  pathname: string;
  navigation: StaffNavigation;
  /** Record title registered by the page for the last crumb. */
  currentTitle?: string;
  triggerRef?: Ref<HTMLButtonElement>;
};

export function StaffTopBar({ workspace, permissions, entries, activeScope, scopeOptions, scopeState, requestScope,
  pathname, navigation, currentTitle, triggerRef, onNavigate }: StaffTopBarProps) {
  const common = useTranslations("common");
  const { isMobile } = useSidebar();
  const { primary, more } = staffDestinations(workspace, navigation, isMobile);
  return <>
    {isMobile && <SidebarTrigger ref={triggerRef} label={common("menu")} aria-haspopup="dialog" className="size-10 shrink-0" />}
    <nav className="staff-destinations" aria-label={navigation.label}>
      {primary.map(item => <Destination key={item.key} item={item} onNavigate={onNavigate} />)}
      {more.length > 0 && <MoreDestinations key={pathname} items={more} label={common("more")} onNavigate={onNavigate} />}
    </nav>
    <div className="staff-school">
      <WorkspaceScopeSwitcher workspace={workspace} entries={entries} activeScope={activeScope} scopeOptions={scopeOptions}
        state={scopeState} onRequest={requestScope} />
    </div>
    <StaffCommandMenu workspace={workspace} permissions={permissions} entries={entries} />
    <StaffBreadcrumbs pathname={pathname} navigation={navigation} currentTitle={currentTitle} />
  </>;
}

type DestinationProps = { item: StaffNavItem; onNavigate: (href: string) => void };

function Destination({ item, onNavigate }: DestinationProps) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(item.href);
  }
  return <Link href={item.href} aria-current={item.active ? "page" : undefined} data-academy-managed-navigation="true" onClick={follow}>
    {item.label}
  </Link>;
}

/** Links stay in the ordinary Tab order. Escape returns to the disclosure button. */
function MoreDestinations({ items, label, onNavigate }: { items: StaffNavItem[]; label: string; onNavigate: DestinationProps["onNavigate"] }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useId();
  const current = items.find(item => item.active);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return <div ref={container} className="staff-more"
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }}>
    <button type="button" ref={trigger} aria-expanded={open} aria-controls={panel}
      data-active={current ? "true" : undefined} onClick={() => setOpen(value => !value)}>
      {label}{current && <span className="sr-only">, {current.label}</span>} <ChevronDown aria-hidden="true" size={15} />
    </button>
    <div id={panel} hidden={!open}>
      {items.map(item => <Destination key={item.key} item={item} onNavigate={href => { close(); onNavigate(href); }} />)}
    </div>
  </div>;
}
