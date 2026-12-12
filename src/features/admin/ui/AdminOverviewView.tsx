import "./admin.css";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { StaffPageHeader } from "@/features/workspace/ui/StaffPageHeader";
import { routes } from "@/lib/routes";

export type AdminOverviewViewProps = {
  eyebrow: string;
  title: string;
  // Omitted means no permission. A failed read must never look like an empty queue.
  invitations?: { id: string; email: string; branchName: string; expiresAt: string }[] | null;
  courses?: { branchId: string; branchName: string; courseId: string; title: string; href: string }[] | null;
};

export function AdminOverviewView({ eyebrow, title, invitations, courses }: AdminOverviewViewProps) {
  const t = useTranslations("staffUi.admin.overview");
  const format = useFormatter();
  const queues = [
    {
      key: "invitations",
      title: t("invitations"),
      empty: t("noInvitations"),
      action: t("manage"),
      rows: invitations == null ? invitations : invitations.slice(0, 5).map((invitation) => ({
        id: invitation.id,
        title: invitation.email,
        context: t("expires", {
          school: invitation.branchName,
          date: format.dateTime(new Date(invitation.expiresAt), { dateStyle: "medium" }),
        }),
        href: routes.admin.users({ invitationId: invitation.id }),
      })),
    },
    {
      key: "courses",
      title: t("courses"),
      empty: t("noCourses"),
      action: t("assign"),
      rows: courses == null ? courses : courses.slice(0, 5).map((course) => ({
        id: `${course.branchId}:${course.courseId}`,
        title: course.title,
        context: course.branchName,
        href: course.href,
      })),
    },
  ];
  return (
    <div className="canvas-page canvas-admin canvas-admin-overview flex flex-col gap-6">
      <StaffPageHeader eyebrow={eyebrow} title={title} />
      {queues.every(({ rows }) => rows === undefined) ? <p>{t("noQueues")}</p> : null}
      {queues.map(({ key, title, action, rows, empty }) => rows !== undefined && (
        <section key={key} aria-labelledby={`admin-${key}`}>
          <h2 id={`admin-${key}`} className="border-b border-border pb-3 text-base font-semibold">{title}</h2>
          {rows === null ? <p role="alert" className="py-4 text-sm">{t("unavailable")}</p>
            : !rows.length ? <p className="py-4 text-sm text-muted-foreground">{empty}</p>
            : <ul className="divide-y divide-border">
              {rows.map((row) => (
                <li key={row.id}>
                  <Link href={row.href} className="group flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 text-sm">
                    <span className="min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]">
                      <span className="block font-medium">{row.title}</span>
                      <span className="block text-muted-foreground">{row.context}</span>
                    </span>
                    <span className="inline-flex items-center gap-2 font-medium underline-offset-4 group-hover:underline">
                      {action}<ArrowRight className="size-4" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>}
        </section>
      ))}
    </div>
  );
}
