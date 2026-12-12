import { headers } from "next/headers";
import { AdminSessionGuard } from "@/features/admin/components/AdminSessionGuard";
import { adminWorkspacePageContext } from "@/features/admin/context";
import { readStaffChrome } from "@/features/staff-ui/chrome.server";
import { preloadStaffFonts } from "@/features/staff-ui/fonts";
import { StaffWorkspaceShell } from "@/features/staff-ui/ui/StaffWorkspaceShell";
import { scopeKey } from "@/lib/admin-scope";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [context, chrome, requestHeaders] = await Promise.all([
    adminWorkspacePageContext(),
    readStaffChrome(),
    headers(),
  ]);
  preloadStaffFonts();
  return (
    <AdminSessionGuard
      key={context.actor.userId}
      actorId={context.actor.userId}
      savedScope={chrome.savedScope}
    >
      <StaffWorkspaceShell
        nonce={requestHeaders.get('x-nonce') ?? undefined}
        key={`${context.actor.userId}:${scopeKey(context.scope)}`}
        workspace="admin"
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
