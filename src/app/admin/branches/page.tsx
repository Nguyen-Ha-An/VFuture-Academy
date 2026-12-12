import { BranchesManager } from "@/features/admin/components/BranchesManager";
import { adminPageContext } from "@/features/admin/context";
import { schoolsDirectory } from "./data";
import { canManageSchoolTeachers } from '@/features/teaching/teacher-summaries';

export default async function BranchesPage() {
  const context = await adminPageContext("branch.read");
  const canReadReports = context.permissions.includes(
    context.scope.kind === "central" ? "report.global.read" : "report.branch.read",
  );
  const { branches, reports } = await schoolsDirectory(context, { withReports: canReadReports });
  const teacherManagementSchoolIds = branches
    .filter(({ id }) => canManageSchoolTeachers(context.actor, id))
    .map(({ id }) => id);
  return (
    <BranchesManager
      initialBranches={branches}
      scope={context.scope}
      actorId={context.actor.userId}
      reports={reports.state === "ready" ? reports.rows : reports.state === "unavailable" ? "unavailable" : undefined}
      canManage={context.scope.kind === "central" && context.permissions.includes("branch.manage")}
      teacherManagementSchoolIds={teacherManagementSchoolIds}
    />
  );
}
