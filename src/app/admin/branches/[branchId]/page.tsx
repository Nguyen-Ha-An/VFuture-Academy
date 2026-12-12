import { notFound, forbidden } from "next/navigation";
import { cookies } from "next/headers";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { formatStaffAuditAction, formatStaffAuditTarget } from "@/features/admin/audit-format";
import { adminPageContext } from "@/features/admin/context";
import { buildSchoolNavigation, SchoolNavigationRequestSchema, type SchoolNavigationRequest } from "@/features/admin/school-navigation";
import { schoolNavigationFor } from "@/features/admin/school-navigation.server";
import { BranchIdSchema } from "@/features/admin/branches";
import { can, effectivePermissions } from "@/lib/permissions";
import { ADMIN_SCOPE_COOKIE } from "@/lib/admin-scope";
import { routes } from "@/lib/routes";
import { SchoolDetailView, type SchoolDetailStat } from "../SchoolDetailView";
import { TeachingCourseId } from "@/features/teaching/assignment-contracts";
import { canManageSchoolTeachers } from "@/features/teaching/teacher-summaries";
import { CourseTeachersManager } from "@/features/teaching/ui/CourseTeachersManager";
import { schoolMembers, schoolOverview } from "../data";

function pageNumber(raw: string | undefined) {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= 10_000 ? value : 1;
}

export default async function BranchPage({
  params,
  searchParams,
}: {
  params: Promise<{ branchId: string }>;
  searchParams: Promise<{ tab?: string; page?: string; courseId?: string }>;
}) {
  const [context, { branchId: raw }, { tab: rawTab, page: rawPage, courseId: rawCourseId }, t, to, format] = await Promise.all([
    adminPageContext(),
    params,
    searchParams,
    getTranslations("centralAdmin"),
    getTranslations("staffUi.admin.org.schoolDetail"),
    getFormatter(),
  ]);
  const [tm, ta, locale] = await Promise.all([
    getTranslations("staffUi.admin.members.profile"),
    getTranslations("staffUi.admin.org.audit"),
    getLocale(),
  ]);
  const parsed = BranchIdSchema.safeParse(raw);
  if (!parsed.success) notFound();
  const branch = context.branches.find((b) => b.id === parsed.data);
  if (!branch) notFound();
  const scope = { kind: "branch" as const, branchId: branch.id };
  if (!can(context.actor, "branch.read", scope)) forbidden();
  const savedScopeKey = (await cookies()).get(ADMIN_SCOPE_COOKIE)?.value ?? null;
  const memberNavigation = (userId: string) => {
    const target = SchoolNavigationRequestSchema.safeParse({ branchId: branch.id, target: 'member', userId });
    return target.success ? buildSchoolNavigation(context, target.data, savedScopeKey) : null;
  };
  const selected = {
    ...context,
    scope,
    permissions: effectivePermissions(context.actor, scope),
  };
  const canReadReports = can(context.actor, "report.branch.read", scope);
  const tabs = [
    "overview",
    ...(can(context.actor, "member.read", scope) ? ["members", "staff"] : []),
    ...(can(context.actor, "content.read", scope) ? ["cms"] : []),
    ...(canManageSchoolTeachers(context.actor, branch.id) ? ["courses"] : []),
  ];
  const tab = tabs.includes(rawTab ?? "") ? rawTab! : "overview";
  const courseId = TeachingCourseId.optional().safeParse(rawCourseId);
  if (tab === "courses" && !courseId.success) notFound();
  const page = pageNumber(rawPage);
  const tabHref = (key: string, query: Record<string, string> = {}) =>
    routes.admin.branch(branch.id, { tab: key === "overview" ? undefined : key, ...query });

  const canReadMembers = can(context.actor, "member.read", scope);
  const [overview, members] = await Promise.all([
    tab === "overview" ? schoolOverview(selected, branch.id, { withReports: canReadReports }) : null,
    tab === "members" || tab === "staff"
      ? schoolMembers(selected, { page, staff: tab === "staff" })
      // The overview previews the first members, so the page has a data card, not just KPIs.
      : tab === "overview" && canReadMembers ? schoolMembers(selected, { page: 1, staff: false }) : null,
  ]);
  const memberRow = (member: NonNullable<typeof members>["items"][number]) => ({
    id: member.id,
    name: member.displayName,
    email: member.email,
    href: memberNavigation(member.id)?.href ?? routes.admin.branch(branch.id, { tab: 'members' }),
    navigation: memberNavigation(member.id) ?? undefined,
    roles: member.assignments.map((assignment) => assignment.roleName).join(", ") || to("noRole"),
    // Same rule as memberStatus() in member-admin-ui: a suspended account wins,
    // otherwise the membership in this school decides.
    status: member.accountStatus === "suspended"
      ? "suspended" as const
      : (member.memberships.find((membership) => membership.branchId === branch.id)?.status ?? "active"),
  });
  const memberLabels = (staff: boolean) => ({
    member: to("columns.member"),
    roles: to("columns.roles"),
    status: to("columns.status"),
    empty: staff ? to("emptyStaff") : to("emptyMembers"),
    unavailable: to("membersUnavailable"),
    pagination: to("pagination"),
  });
  const actorName = (id: string | null) => (id ? overview?.actors?.[id.toLowerCase()]?.name : undefined);
  const activity = overview?.counts?.recentActivity
    ? {
        title: to("activityTitle"),
        emptyLabel: to("activityEmpty"),
        items: overview.counts.recentActivity.slice(0, 6).map((entry) => {
          const label = formatStaffAuditAction(entry.action, locale).label;
          const target = entry.targetType === "user" ? actorName(entry.targetId) : undefined;
          return {
            id: entry.id,
            actor: { name: actorName(entry.actorId) ?? (entry.actorId ? tm("unknownGrantor") : ta("system")) },
            // The verb follows the name: lower-case in Vietnamese ("Lan đã cấp vai trò").
            action: locale === "vi" && label ? label.charAt(0).toLocaleLowerCase("vi") + label.slice(1) : label,
            target: target ?? formatStaffAuditTarget(entry.targetType, locale),
            href: entry.targetType === "user" && canReadMembers ? memberNavigation(entry.targetId)?.href : undefined,
            at: entry.at,
          };
        }),
      }
    : undefined;

  const percent = (value: number | null) =>
    value === null ? "—" : format.number(value / 100, { style: "percent", maximumFractionDigits: 1 });
  const stats: SchoolDetailStat[] = [];
  if (overview) {
    const { counts, report } = overview;
    for (const key of ["members", "enrollments", "pendingGrading"] as const) {
      // A count the actor may not read is absent from the dashboard: hide it; a failed read says Unavailable.
      if (counts === null) stats.push({ key, label: to(`stats.${key}`), value: null });
      else if (counts[key] !== undefined) stats.push({ key, label: to(`stats.${key}`), value: counts[key] ?? null });
    }
    if (report.state !== "hidden") {
      const cells = report.state === "ready" ? report.cells : null;
      const failed = report.state === "unavailable";
      stats.push(
        { key: "activeLearners", label: to("stats.activeLearners"), value: failed ? null : cells ? cells.activeLearners30d : "—" },
        {
          key: "completion",
          label: to("stats.completion"),
          value: failed ? null : percent(cells?.completionPercent ?? null),
          hint: cells ? to("stats.completedHint", { completed: cells.completedEnrollments, total: cells.enrollments }) : undefined,
        },
        { key: "averageScore", label: to("stats.averageScore"), value: failed ? null : percent(cells?.averagePercent ?? null) },
      );
    }
  }

  const enterTarget: SchoolNavigationRequest = { branchId: branch.id,
    target: tab === 'cms' ? 'library' : tab === 'members' || tab === 'staff' ? 'members' : 'overview' };
  const enterNavigation = await schoolNavigationFor(enterTarget);
  const reportNavigation = canReadReports ? await schoolNavigationFor({ branchId: branch.id, target: 'reports' }) : null;

  const viewTabs = [
    ...tabs.map((key) => ({ key, label: key === "courses" ? (locale === "vi" ? "Khóa học và giáo viên" : "Courses & teachers") : t(key), href: tabHref(key), current: key === tab })),
    ...(reportNavigation
      ? [{ key: "reports", label: t("reports"), href: reportNavigation.href, navigation: reportNavigation, current: false, external: true }]
      : []),
  ];

  return (
    <SchoolDetailView
      school={{ id: branch.id, name: branch.name, description: branch.city ? `${t("schools")} · ${branch.city}` : t("schools") }}
      tabs={viewTabs}
      tabsLabel={to("sections")}
      teacherManagement={tabs.includes("courses") && tab !== "courses" ? { href: tabHref("courses"), label: t("manageTeachers") } : undefined}
      enter={enterNavigation ? { navigation: enterNavigation, label: t("enterSchool") } : undefined}
      stats={overview ? stats : undefined}
      unavailableLabel={to("unavailable")}
      activity={activity}
      members={
        tab === "members" || tab === "staff"
          ? {
              title: tab === "staff" ? to("staffTitle") : to("membersTitle"),
              rows: members ? members.items.map(memberRow) : null,
              page,
              hasMore: members?.hasMore ?? false,
              previousHref: page > 1 ? tabHref(tab, page - 1 > 1 ? { page: String(page - 1) } : {}) : null,
              nextHref: members?.hasMore ? tabHref(tab, { page: String(page + 1) }) : null,
              labels: memberLabels(tab === "staff"),
            }
          : tab === "overview" && canReadMembers
            ? {
                title: to("previewTitle"),
                rows: members ? members.items.slice(0, 5).map(memberRow) : null,
                page: 1,
                hasMore: false,
                previousHref: null,
                nextHref: null,
                labels: memberLabels(false),
                action: { label: to("viewAllMembers"), href: tabHref("members") },
              }
            : undefined
      }
      content={tab === "courses" ? <CourseTeachersManager branchId={branch.id} courseId={courseId.data} locale={locale === "en" ? "en" : "vi"} /> : undefined}
      note={tab === "cms" ? to("cmsDescription") : undefined}
    />
  );
}
