import { headers } from "next/headers";
import { AdminSessionGuard } from "@/features/admin/components/AdminSessionGuard";
import { readStaffChrome } from "@/features/staff-ui/chrome.server";
import { preloadStaffFonts } from "@/features/staff-ui/fonts";
import { StaffWorkspaceShell } from "@/features/staff-ui/ui/StaffWorkspaceShell";
import { gradingPageContext } from "@/features/workspace/context";
import { scopeKey } from "@/lib/admin-scope";
import { routes } from "@/lib/routes";

export const dynamic = "force-dynamic";

export default async function GradingLayout({ children }: { children: React.ReactNode }) {
  const [context, chrome, requestHeaders] = await Promise.all([
    gradingPageContext(),
    readStaffChrome(),
    headers(),
  ]);
  preloadStaffFonts();
  return (
    <AdminSessionGuard
      key={context.actor.userId}
      actorId={context.actor.userId}
      savedScope={chrome.savedScope}
      destination={routes.grading.dashboard()}
    >
      <StaffWorkspaceShell
        nonce={requestHeaders.get('x-nonce') ?? undefined}
        key={`${context.actor.userId}:${scopeKey(context.scope)}`}
        workspace="grading"
        chrome={chrome}
        permissions={context.permissions}
        scopeOptions={context.options}
        activeScope={context.scope}
        entries={context.entries}
      >
        {children}
      </StaffWorkspaceShell>
    </AdminSessionGuard>
  );
}
