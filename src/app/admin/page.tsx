import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { adminPageContext, adminWorkspacePageContext } from "@/features/admin/context";
import { managementRead } from "@/features/admin/management";
import type { ManagedInvitation } from "@/features/admin/management-contracts";
import { missingTeacherCourses } from "@/features/teaching/teacher-summaries";
import { AdminOverviewView } from "@/features/admin/ui/AdminOverviewView";
import { firstAdminDestination } from "@/lib/admin-navigation";
import { routes } from "@/lib/routes";
import { scopeKey } from "@/lib/admin-scope";

export default async function AdminPage() {
  // The overview itself still needs `admin.access`. An operator admitted only
  // by a narrow destination is sent to that destination instead of a dead end.
  const workspace = await adminWorkspacePageContext();
  if (!workspace.permissions.includes("admin.access")) {
    const destination = firstAdminDestination(workspace.permissions);
    if (destination && destination !== routes.admin.dashboard()) redirect(destination);
  }
  const context = await adminPageContext();
  const [t, locale] = await Promise.all([getTranslations("centralAdmin"), getLocale()]);
  const canInvite = context.permissions.includes("member.read") && context.permissions.includes("membership.manage");
  const canAssign = context.permissions.includes("branch.read") && context.permissions.includes("teaching.assignment.manage");
  const [invitations, courses] = await Promise.all([
    canInvite ? managementRead<ManagedInvitation[]>(context, "pendingInvitations").then((rows) =>
      rows.map(({ id, email, expiresAt, branchId }) => ({
        id, email, expiresAt,
        branchName: context.branches.find((branch) => branch.id === branchId)?.name ?? branchId,
      })),
    ).catch(() => null) : undefined,
    canAssign ? missingTeacherCourses(context, locale === "en" ? "en" : "vi").catch(() => null) : undefined,
  ]);
  const activeScope = context.options.find((option) => scopeKey(option.scope) === scopeKey(context.scope));
  return <AdminOverviewView
    title={t("overview")}
    eyebrow={context.scope.kind === "central" ? t("central") : activeScope?.label ?? t("scope")}
    invitations={invitations}
    courses={courses}
  />;
}
