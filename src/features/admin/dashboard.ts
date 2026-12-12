import "server-only";
import { can, type Permission } from "@/lib/permissions";
import { supabaseService } from "@/lib/supabase/server";
import type { AdminContext } from "./context";
import type { AdminAuditEntry } from "./management-contracts";
import { managementRead } from "./management";
/** The `dashboard` management operation (plus the two counts this module adds). */
export type AdminDashboardData = {
  members?: number;
  schools?: number;
  enrollments?: number;
  pendingGrading?: number;
  pendingReview?: number;
  publishedContent?: number;
  recentActivity?: AdminAuditEntry[];
};

/** Current review requests by state (a snapshot, never given a delta). */
export type ReviewPipeline = {
  pending: number;
  changesRequested: number;
  approved: number;
};

type DashboardRead = keyof AdminDashboardData | "reviewPipeline";
type DashboardSummary = AdminDashboardData & { reviewPipeline?: ReviewPipeline; unavailable?: DashboardRead[] };

/** Permissions that gate each field of the `dashboard` operation (20260906065949_admin_management.sql). */
const OPERATION_FIELDS: ReadonlyArray<[DashboardRead, Permission]> = [
  ["members", "member.read"],
  ["schools", "branch.read"],
  ["enrollments", "learning.read"],
  ["pendingGrading", "grading.read"],
  ["recentActivity", "audit.read"],
];

const CONTENT_TABLES = [
  "courses",
  "resources",
  "opportunities",
  "bank_questions",
] as const;

type CountResponse = { count: number | null; error: unknown };
type RowsResponse = { data: unknown; error: unknown };

const OPEN_REVIEW_STATUSES = ["pending", "changes_requested", "approved"] as const;
const REVIEW_PAGE_SIZE = 1000;
/** A bigger history is reported as unavailable rather than silently truncated. */
const REVIEW_MAX_PAGES = 20;
const REVIEW_ID_CHUNK = 200;

type ReviewRequestRow = {
  content_type: string;
  content_id: string;
  status: string;
  submitted_at: string;
};

type ReviewDatabase = ReturnType<typeof supabaseService>;

/** Reads every page of a query; throws when the page cap is reached (never a silent truncation). */
async function readAllPages(
  page: (from: number, to: number) => PromiseLike<RowsResponse>,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let index = 0; index < REVIEW_MAX_PAGES; index += 1) {
    const from = index * REVIEW_PAGE_SIZE;
    const response = await page(from, from + REVIEW_PAGE_SIZE - 1);
    if (response.error || !Array.isArray(response.data))
      throw new Error("Unable to load reviews");
    for (const row of response.data) {
      if (typeof row !== "object" || row === null)
        throw new Error("Unable to load reviews");
      rows.push(row as Record<string, unknown>);
    }
    if (response.data.length < REVIEW_PAGE_SIZE) return rows;
  }
  throw new Error("Review history is too large to count");
}

/**
 * Counts content items by the state of their latest review request, the same definition the
 * Studio home and course lists use (`contentStage`). A resubmission never rewrites an earlier
 * `changes_requested` row, so counting rows would keep growing with history.
 */
export function latestReviewPipeline(
  rows: readonly ReviewRequestRow[],
): ReviewPipeline {
  const latest = new Map<string, ReviewRequestRow>();
  for (const row of rows) {
    const key = `${row.content_type}:${row.content_id}`;
    const current = latest.get(key);
    if (!current || Date.parse(row.submitted_at) > Date.parse(current.submitted_at))
      latest.set(key, row);
  }
  const pipeline: ReviewPipeline = { pending: 0, changesRequested: 0, approved: 0 };
  for (const { status } of latest.values()) {
    if (status === "pending") pipeline.pending += 1;
    else if (status === "changes_requested") pipeline.changesRequested += 1;
    else if (status === "approved") pipeline.approved += 1;
  }
  return pipeline;
}

function reviewRequestRow(row: Record<string, unknown>): ReviewRequestRow {
  const { content_type, content_id, status, submitted_at } = row;
  if (
    typeof content_type !== "string" ||
    typeof content_id !== "string" ||
    typeof status !== "string" ||
    typeof submitted_at !== "string"
  )
    throw new Error("Unable to load reviews");
  return { content_type, content_id, status, submitted_at };
}

async function openReviewPipeline(
  database: ReviewDatabase,
): Promise<ReviewPipeline> {
  // Items with at least one open request are the only ones that can count.
  const candidates = await readAllPages((from, to) =>
    database
      .from("cms_review_requests")
      .select("content_type, content_id")
      .in("status", [...OPEN_REVIEW_STATUSES])
      .order("id", { ascending: true })
      .range(from, to) as PromiseLike<RowsResponse>,
  );
  const idsByType = new Map<string, Set<string>>();
  for (const row of candidates) {
    if (typeof row.content_type !== "string" || typeof row.content_id !== "string")
      throw new Error("Unable to load reviews");
    const ids = idsByType.get(row.content_type) ?? new Set<string>();
    ids.add(row.content_id);
    idsByType.set(row.content_type, ids);
  }
  const chunks: Array<[string, string[]]> = [];
  for (const [type, ids] of idsByType) {
    const list = [...ids];
    for (let index = 0; index < list.length; index += REVIEW_ID_CHUNK)
      chunks.push([type, list.slice(index, index + REVIEW_ID_CHUNK)]);
  }
  // Their full request history decides which request is the latest one.
  const histories = await Promise.all(
    chunks.map(([type, ids]) =>
      readAllPages((from, to) =>
        database
          .from("cms_review_requests")
          .select("content_type, content_id, status, submitted_at")
          .eq("content_type", type)
          .in("content_id", ids)
          .order("id", { ascending: true })
          .range(from, to) as PromiseLike<RowsResponse>,
      ),
    ),
  );
  return latestReviewPipeline(histories.flat().map(reviewRequestRow));
}

/** Compatibility summary for the dashboard API. The Admin home uses scoped action lists. */
export async function adminDashboardSummary(context: AdminContext): Promise<DashboardSummary> {
  const unavailable = new Set<DashboardRead>();
  const database = supabaseService();
  const scope = context.scope;
  const branchId = scope.kind === "branch" ? scope.branchId : null;

  const operation = async (): Promise<AdminDashboardData> => {
    try {
      return await managementRead<AdminDashboardData>(context, "dashboard");
    } catch {
      for (const [key, permission] of OPERATION_FIELDS)
        if (can(context.actor, permission, scope)) unavailable.add(key);
      return {};
    }
  };

  const reviewCounts = async (): Promise<ReviewPipeline | undefined> => {
    // CMS ownership is captured in the immutable snapshot, not client filters,
    // so review counts are only shown for the central scope.
    if (scope.kind !== "central") return undefined;
    if (!can(context.actor, "content.review", { kind: "central" }))
      return undefined;
    try {
      return await openReviewPipeline(database);
    } catch {
      unavailable.add("pendingReview");
      unavailable.add("reviewPipeline");
      return undefined;
    }
  };

  const publishedContent = async (): Promise<number | undefined> => {
    if (!can(context.actor, "content.read", scope)) return undefined;
    try {
      const counts = await Promise.all(
        CONTENT_TABLES.map(async (table) => {
          let query = database
            .from(table)
            .select("id", { count: "exact", head: true })
            .eq("status", "published");
          if (branchId)
            query = query
              .eq("ownership_kind", "branch")
              .eq("owner_branch_id", branchId);
          const response = (await query) as CountResponse;
          if (response.error) throw new Error("Unable to load content overview");
          return response.count ?? 0;
        }),
      );
      return counts.reduce((sum, count) => sum + count, 0);
    } catch {
      unavailable.add("publishedContent");
      return undefined;
    }
  };

  const [base, reviews, published] = await Promise.all([operation(), reviewCounts(), publishedContent()]);
  const result: DashboardSummary = { ...base };
  if (reviews) {
    result.pendingReview = reviews.pending;
    result.reviewPipeline = reviews;
  }
  if (published !== undefined) result.publishedContent = published;
  if (unavailable.size) result.unavailable = [...unavailable];
  return result;
}
