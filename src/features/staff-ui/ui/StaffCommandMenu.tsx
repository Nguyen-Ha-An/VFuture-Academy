"use client";

import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { SearchIcon } from "lucide-react";
import { useApplePlatform, useCommandShortcut } from "@/components/command-shortcut";
import { cn } from "@/lib/ui-cn";
import type { Permission } from "@/lib/permissions";
import type { WorkspaceEntries } from "@/lib/workspace-navigation";
import type { StaffWorkspace } from "@/lib/workspaces";

export type StaffCommandMenuProps = {
  workspace: StaffWorkspace;
  permissions: Permission[];
  entries: WorkspaceEntries;
  className?: string;
};

/** cmdk lives only in this chunk; the import is started on first intent (hover, focus, shortcut). */
const loadDialog = () => import("./StaffCommandDialog");
const StaffCommandDialog = lazy(() => loadDialog().then((module) => ({ default: module.StaffCommandDialog })));

/**
 * Top-bar search trigger plus the global ⌘K / Ctrl+K shortcut. The palette itself
 * (StaffCommandDialog, cmdk) is lazy so it stays out of the initial shell chunk.
 */
export function StaffCommandMenu({ workspace, permissions, entries, className }: StaffCommandMenuProps) {
  const t = useTranslations("staffUi.shell.command");
  const [open, setOpen] = useState(false);
  const [requested, setRequested] = useState(false);
  const openRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Server snapshot is "not Apple" so the SSR markup is stable; the client corrects it after hydration.
  const apple = useApplePlatform();

  const setMenuOpen = useCallback((next: boolean) => {
    if (next) setRequested(true);
    openRef.current = next;
    setOpen(next);
  }, []);

  useCommandShortcut({
    isOpen: () => openRef.current,
    onToggle: (next) => {
      void loadDialog();
      setMenuOpen(next);
    },
  });

  const preload = () => void loadDialog();

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={t("trigger")}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts={apple ? "Meta+K" : "Control+K"}
        onClick={() => setMenuOpen(true)}
        onPointerEnter={preload}
        onFocus={preload}
        title={t("trigger") + (apple ? " (⌘K)" : " (Ctrl K)")}
        className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", className)}
      >
        <SearchIcon className="size-5" aria-hidden="true" />
      </button>
      {requested ? (
        <Suspense fallback={null}>
          <StaffCommandDialog open={open} onOpenChange={setMenuOpen} workspace={workspace} permissions={permissions} entries={entries} returnFocus={() => triggerRef.current?.focus({ preventScroll: true })} />
        </Suspense>
      ) : null}
    </>
  );
}
