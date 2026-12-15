"use client";

import { staffFetch } from '@/features/workspace/staff-fetch';
import "@/features/admin/ui/admin.css";
import Link from "next/link";
import { AccountControls } from "./AccountControls";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";

import { SearchIcon, UserPlus } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { CanvasButton as Button, CanvasTextInput, CanvasSelect, CanvasTable, CanvasResponsive } from "@/features/canvas/ui";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import type {
  InvitationCreated,
  ManagementOptions,
  ManagedInvitation,
  MemberPage,
} from "@/features/admin/management-contracts";
import {
  DataCard,
  DataPagination,
  EmptyState,
  RowActions,
  StatusBadge,
} from "@/features/staff-ui/components";
import { StaffPageHeader } from "@/features/workspace/ui/StaffPageHeader";
import type { AdminScope } from "@/lib/admin-scope";
import {
  ConfirmationDialog,
  ErrorState,
  ManagementRequestError,
  RequestStatus,
  responseData,
  scopedUrl,
  scopeLabel,
  memberInitials,
  memberStatus,
  useRoleDisplayName,
} from "./member-admin-ui";

type Filters = { query: string; status: string; roleId: string; kind: string };

/** `?invite=1` (the command menu’s "Invite member" action) opens the invite sheet once. */
const INVITE_PARAM = "invite";

function dropInviteParam() {
  const search = new URLSearchParams(window.location.search);
  if (!search.has(INVITE_PARAM)) return;
  search.delete(INVITE_PARAM);
  const query = search.toString();
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
  );
}

function filtersFromSearch(search: URLSearchParams): Filters {
  return {
    query: search.get("memberQuery") ?? "",
    status: search.get("memberStatus") ?? "",
    roleId: search.get("memberRole") ?? "",
    kind: search.get("memberKind") ?? "",
  };
}

function writeCommittedFilters(filters: Filters, page: number) {
  const search = new URLSearchParams(window.location.search);
  const values = {
    memberQuery: filters.query,
    memberStatus: filters.status,
    memberRole: filters.roleId,
    memberKind: filters.kind,
    memberPage: page > 1 ? String(page) : "",
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) search.set(key, value);
    else search.delete(key);
  }
  const query = search.toString();
  const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}`;
  if (`${window.location.pathname}${window.location.search}` === nextUrl) return;
  window.history.replaceState(
    window.history.state,
    "",
    nextUrl,
  );
}

function memberRequestKey(
  filters: Filters,
  page: number,
  scope: AdminScope,
  actorId?: string,
) {
  return JSON.stringify([
    scope.kind,
    scope.kind === "branch" ? scope.branchId : null,
    actorId ?? null,
    filters.query,
    filters.status,
    filters.roleId,
    filters.kind,
    page,
  ]);
}

function memberDetailsUrl(
  id: string,
  currentSearch: string,
  filters: Filters,
  page: number,
) {
  const search = new URLSearchParams(currentSearch);
  // The invite sheet is a one-time entry point; returning from a profile must not reopen it.
  search.delete(INVITE_PARAM);
  const values = {
    memberQuery: filters.query,
    memberStatus: filters.status,
    memberRole: filters.roleId,
    memberKind: filters.kind,
    memberPage: page > 1 ? String(page) : "",
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) search.set(key, value);
    else search.delete(key);
  }
  const query = search.toString();
  return `/admin/users/${encodeURIComponent(id)}${query ? `?${query}` : ""}`;
}

export function MembersDirectory({
  scope,
  actorId,
}: {
  scope: AdminScope;
  actorId?: string;
}) {
  const t = useTranslations("memberAdmin");
  const tm = useTranslations("staffUi.admin.members");
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() ?? "";
  const invitationId = searchParams?.get("invitationId") || null;
  const showInvitations = Boolean(invitationId) || searchParams?.get("tab") === "invitations";
  const initialFilters = useMemo(
    () => filtersFromSearch(new URLSearchParams(searchKey)),
    [searchKey],
  );
  const initialPage = useMemo(
    () =>
      Math.max(
        1,
        Number.parseInt(
          new URLSearchParams(searchKey).get("memberPage") ?? "1",
          10,
        ) || 1,
      ),
    [searchKey],
  );
  const urlFor = useCallback(
    (
      path: string,
      params: Record<string, string | number | null | undefined> = {},
    ) => scopedUrl(path, scope, { ...params, actorId }),
    [scope, actorId],
  );
  const format = useFormatter();
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [committedFilters, setCommittedFilters] =
    useState<Filters>(initialFilters);
  const [page, setPage] = useState<MemberPage | null>(null);
  const [options, setOptions] = useState<ManagementOptions | null>(null);
  const [invitations, setInvitations] = useState<ManagedInvitation[]>([]);
  const [supportError, setSupportError] = useState(false);
  const [supportLoading, setSupportLoading] = useState(true);
  const [pending, setPending] = useState<{ action: "reissue" | "revoke"; invitation: ManagedInvitation } | null>(null);
  const [mutationError, setMutationError] = useState("");
  const roleName = useRoleDisplayName();
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const retryRef = useRef({ page: initialPage, filters: initialFilters });
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteStatus, setInviteStatus] = useState("");
  const inviteAutoOpenedRef = useRef(false);
  const inviteRequested =
    new URLSearchParams(searchKey).get(INVITE_PARAM) === "1";
  const [invitationAction, setInvitationAction] = useState<string | null>(null);
  const invitationActionRef = useRef<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const supportingRequestRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const acceptedMemberRequestKeyRef = useRef<string | null>(null);

  const loadMembers = useCallback(
    async (nextPage: number, nextFilters: Filters) => {
      retryRef.current = { page: nextPage, filters: nextFilters };
      const nextRequestKey = memberRequestKey(
        nextFilters,
        nextPage,
        scope,
        actorId,
      );
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      const generation = ++generationRef.current;
      setLoading(true);
      setError(false);
      try {
        const result = await responseData<MemberPage>(
          await staffFetch(
            urlFor("/api/v1/admin/users", {
              query: nextFilters.query,
              status: nextFilters.status,
              roleId: nextFilters.roleId,
              kind: nextFilters.kind,
              page: nextPage,
              pageSize: 20,
            }),
            { signal: controller.signal },
          ),
        );
        if (generation !== generationRef.current) return;
        acceptedMemberRequestKeyRef.current = nextRequestKey;
        setPage(result);
        setCommittedFilters(nextFilters);
        writeCommittedFilters(nextFilters, nextPage);
        setStatus("");
      } catch (caught) {
        if (
          (caught as Error).name === "AbortError" ||
          generation !== generationRef.current
        )
          return;
        setError(true);
        setStatus("");
      } finally {
        if (generation === generationRef.current) setLoading(false);
      }
    },
    [actorId, scope, urlFor],
  );

  const loadSupportingData = useCallback(async () => {
    setSupportError(false);
    setSupportLoading(true);
    supportingRequestRef.current?.abort();
    const controller = new AbortController();
    supportingRequestRef.current = controller;
    try {
      const nextOptions = await responseData<ManagementOptions>(
        await staffFetch(urlFor("/api/v1/admin/options"), {
          signal: controller.signal,
        }),
      );
      if (controller.signal.aborted) return;
      setOptions(nextOptions);
      const nextInvitations = showInvitations && nextOptions.permissions.includes(
        "membership.manage",
      )
        ? await responseData<ManagedInvitation[]>(
            await staffFetch(urlFor("/api/v1/admin/invitations", { invitationId }), {
              signal: controller.signal,
            }),
          )
        : [];
      if (!controller.signal.aborted) setInvitations(nextInvitations);
    } catch (caught) {
      if ((caught as Error).name !== "AbortError" && !controller.signal.aborted) setSupportError(true);
    } finally {
      if (!controller.signal.aborted) setSupportLoading(false);
    }
  }, [urlFor, showInvitations, invitationId]);

  useEffect(() => {
    if (showInvitations) return;
    setFilters(initialFilters);
    setCommittedFilters(initialFilters);
    const nextRequestKey = memberRequestKey(
      initialFilters,
      initialPage,
      scope,
      actorId,
    );
    if (acceptedMemberRequestKeyRef.current !== nextRequestKey) {
      void loadMembers(initialPage, initialFilters);
    }
    return () => requestRef.current?.abort();
  }, [actorId, initialFilters, initialPage, loadMembers, scope, showInvitations]);

  useEffect(() => {
    void loadSupportingData();
    return () => supportingRequestRef.current?.abort();
  }, [loadSupportingData]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void loadMembers(1, filters);
  }

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invitationActionRef.current) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    invitationActionRef.current = "create";
    setInvitationAction("create");
    try {
      const { inviteUrl, emailSubmitted, ...invitation } = await postInvite({
        email: String(values.get("email") ?? ""),
        branchId: String(values.get("branchId") ?? ""),
        roleId: String(values.get("roleId") ?? "") || null,
      });
      setInvitations((current) => [invitation, ...current]);
      setInviteUrl(inviteUrl);
      setInviteStatus(emailSubmitted ? tm("emailSubmitted") : tm("emailFallback"));
      form.reset();
    } catch {
      setInviteStatus(t("error"));
    } finally {
      invitationActionRef.current = null;
      setInvitationAction(null);
    }
  }

  async function postInvite(input: {
    email: string;
    branchId: string;
    roleId: string | null;
  }): Promise<InvitationCreated> {
    setInviteStatus("");
    setInviteUrl(null);
    return responseData<InvitationCreated>(
      await staffFetch(urlFor("/api/v1/admin/invitations"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    );
  }

  async function confirmInvitation() {
    if (!pending || invitationActionRef.current) return;
    const { action, invitation } = pending;
    invitationActionRef.current = invitation.id;
    setInvitationAction(invitation.id);
    setMutationError("");
    setStatus("");
    try {
      const result = await responseData<{ revoked: true } | InvitationCreated>(
        await staffFetch(urlFor(`/api/v1/admin/invitations/${encodeURIComponent(invitation.id)}/${action}`), { method: "POST" }),
      );
      // The one-time URL lives only in the open sheet, never in the list or history.
      let replacement: ManagedInvitation | undefined;
      if ("inviteUrl" in result) {
        const { inviteUrl, emailSubmitted, ...record } = result;
        replacement = record;
        setInviteUrl(inviteUrl);
        setInviteStatus(emailSubmitted ? tm("emailSubmitted") : tm("emailFallback"));
        setInviteOpen(true);
      } else {
        setStatus(tm("revoked"));
      }
      setInvitations((current) => {
        const updated = current.map((item) => item.id === invitation.id ? { ...item, status: "revoked" as const } : item);
        return replacement ? [replacement, ...updated] : updated;
      });
      setPending(null);
    } catch (caught) {
      setMutationError(caught instanceof ManagementRequestError && caught.code === "REVISION_CONFLICT"
        ? tm("invitationConflict") : t("error"));
    } finally {
      invitationActionRef.current = null;
      setInvitationAction(null);
    }
  }

  const canInvite = options?.permissions.includes("membership.manage") ?? false;
  const branchName = (branchId: string) =>
    options?.branches.find((branch) => branch.id === branchId)?.name ?? branchId;

  useEffect(() => {
    if (!inviteRequested || !canInvite || inviteAutoOpenedRef.current) return;
    inviteAutoOpenedRef.current = true;
    setInviteOpen(true);
  }, [canInvite, inviteRequested]);

  function changeInviteOpen(next: boolean) {
    if (!next && invitationActionRef.current) return;
    setInviteOpen(next);
    if (next) return;
    // A one-time link is shown once; closing the sheet forgets it.
    setInviteUrl(null);
    setInviteStatus("");
    dropInviteParam();
  }

  function copyEmail(email: string) {
    if (!navigator.clipboard) { setStatus(t("error")); return; }
    void navigator.clipboard
      .writeText(email)
      .then(() => setStatus(tm("emailCopied")))
      .catch(() => setStatus(t("error")));
  }

  const directoryQuery = new URLSearchParams(searchKey);
  directoryQuery.delete("invitationId");
  directoryQuery.delete("tab");
  directoryQuery.delete(INVITE_PARAM);
  const directoryHref = directoryQuery.size ? `/admin/users?${directoryQuery}` : "/admin/users";
  directoryQuery.set("tab", "invitations");
  const invitationsHref = `/admin/users?${directoryQuery}`;
  const currentPage = page?.page ?? 1;
  const filterForm = (
    <form
      onSubmit={submitSearch}
      role="search"
      className="canvas-toolbar flex flex-col gap-3"
    >
      <div className="w-full min-w-0 flex-1">
        <CanvasTextInput
          label={<span className="sr-only">{t("search")}</span>}
          renderBeforeInput={<SearchIcon aria-hidden="true" className="size-4 text-muted-foreground" />}
          type="search"
          maxLength={160}
          placeholder={tm("searchPlaceholder")}
          value={filters.query}
          onChange={(query) =>
            setFilters((current) => ({ ...current, query }))
          }
        />
      </div>
      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto]">
        <div className="min-w-0">
          <CanvasSelect
            label={<span className="sr-only">{t("status")}</span>}
            value={filters.status}
            onChange={(status) =>
              setFilters((current) => ({ ...current, status }))
            }
            options={[{ value: "", label: t("allStatuses") }, { value: "active", label: t("active") }, { value: "suspended", label: t("suspended") }]}
          />
        </div>
        <div className="min-w-0">
          <CanvasSelect
            label={<span className="sr-only">{t("roles")}</span>}
            value={filters.roleId}
            onChange={(roleId) =>
              setFilters((current) => ({ ...current, roleId }))
            }
            options={[{ value: "", label: t("allRoles") }, ...(options?.roles ?? []).map((role) => ({ value: role.id, label: role.builtIn ? roleName(role.id, role.name) : role.name }))]}
          />
        </div>
        <div className="min-w-0">
          <CanvasSelect
            label={<span className="sr-only">{t("kind")}</span>}
            value={filters.kind}
            onChange={(kind) =>
              setFilters((current) => ({ ...current, kind }))
            }
            options={[{ value: "", label: t("allKinds") }, { value: "learner", label: t("learner") }, { value: "staff", label: t("staff") }]}
          />
        </div>
        <Button type="submit" variant="outline">
          {t("search")}
        </Button>
      </div>
    </form>
  );

  return (
    <section className="canvas-page canvas-admin space-y-6" aria-label={t("title")}>
      <StaffPageHeader
        title={t("title")}
        eyebrow={t("administration")}
        actions={
          canInvite && !invitationId ? (
            <Button disabled={!options?.branches.length || supportLoading} onClick={() => setInviteOpen(true)}>
              <UserPlus aria-hidden="true" />
              {t("inviteMember")}
            </Button>
          ) : null
        }
      />
      {canInvite ? (
        <nav className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border text-sm" aria-label={t("title")}>
          <Link href={directoryHref} aria-current={!showInvitations ? "page" : undefined}
            className="py-2 hover:underline aria-[current=page]:border-b-2 aria-[current=page]:border-current">{tm("directory")}</Link>
          <Link href={invitationsHref} aria-current={showInvitations ? "page" : undefined}
            className="py-2 hover:underline aria-[current=page]:border-b-2 aria-[current=page]:border-current">{invitationId ? tm("allInvitations") : t("invitations")}</Link>
        </nav>
      ) : null}
      {supportError ? <ErrorState onRetry={() => void loadSupportingData()} /> : null}
      {showInvitations && supportLoading ? <RequestStatus>{t("loading")}</RequestStatus> : null}
      {showInvitations && !supportLoading && !supportError && !canInvite ? <p role="alert">{tm("unavailable")}</p> : null}
      {!showInvitations ? <>
      {error ? (
        <ErrorState
          onRetry={() => void loadMembers(retryRef.current.page, retryRef.current.filters)}
        />
      ) : null}
      {error && page?.items.length ? <p className="text-sm text-muted-foreground">{tm("previousResults")}</p> : null}
      <DataCard
        className="canvas-panel"
        toolbar={filterForm}
        footer={
          currentPage > 1 || page?.hasMore ? (
            <DataPagination
              mode="hasMore"
              page={currentPage}
              hasMore={Boolean(page?.hasMore)}
              label={t("title")}
              labels={{ previous: t("previous"), next: t("next") }}
              summary={t("page", { page: currentPage })}
              onPageChange={(nextPage) => {
                if (!loading) void loadMembers(nextPage, committedFilters);
              }}
            />
          ) : null
        }
      >
        <CanvasResponsive query={{ phone: { maxWidth: "47.99rem" }, tablet: { minWidth: "48rem", maxWidth: "63.99rem" }, desktop: { minWidth: "64rem" } }}
          props={{ phone: { showSchool: false, showRole: false }, tablet: { showSchool: true, showRole: false }, desktop: { showSchool: true, showRole: true } }}>
          {(responsive) => (
        <CanvasTable layout="fixed" caption={() => t("title")} hover>
          <CanvasTable.Head>
            <CanvasTable.Row className="hover:bg-transparent">
              <CanvasTable.ColHeader id="admin-members-col-0">{tm("member")}</CanvasTable.ColHeader>
              {responsive?.showSchool ? <CanvasTable.ColHeader id="admin-members-col-1" className="hidden md:table-cell">{t("school")}</CanvasTable.ColHeader> : null}
              {responsive?.showRole ? <CanvasTable.ColHeader id="admin-members-col-2" className="hidden lg:table-cell">{t("roles")}</CanvasTable.ColHeader> : null}
              <CanvasTable.ColHeader width="7rem" id="admin-members-col-3" className="w-28 md:w-auto">{t("status")}</CanvasTable.ColHeader>
              <CanvasTable.ColHeader width="3rem" id="admin-members-col-4" className="w-12">
                <span className="sr-only">{tm("actions")}</span>
              </CanvasTable.ColHeader>
            </CanvasTable.Row>
          </CanvasTable.Head>
          <CanvasTable.Body>
            {page?.items.map((member) => {
              const href = memberDetailsUrl(member.id, searchKey, committedFilters, currentPage);
              const effectiveStatus = memberStatus(member, scope);
              const schools = member.memberships
                .filter((membership) => membership.status === "active")
                .map((membership) => membership.branchName)
                .join(", ");
              const roles = member.assignments
                .map((assignment) => roleName(assignment.roleId, assignment.roleName))
                .join(", ");
              return (
                <CanvasTable.Row key={member.id}>
                  <CanvasTable.Cell className="py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar className="hidden size-9 sm:flex" aria-hidden="true">
                        <AvatarFallback>{memberInitials(member.displayName)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <Link
                          className="block truncate font-medium leading-normal text-foreground underline-offset-4 hover:underline"
                          href={href}
                        >
                          {member.displayName}
                        </Link>
                        <p className="truncate text-xs leading-normal text-muted-foreground">
                          {member.email}
                        </p>
                        {schools && !responsive?.showSchool ? <p className="mt-1 whitespace-normal text-xs leading-normal text-muted-foreground">{schools}</p> : null}
                        {roles && !responsive?.showRole ? <p className="whitespace-normal text-xs leading-normal text-muted-foreground">{roles}</p> : null}
                      </div>
                    </div>
                  </CanvasTable.Cell>
                  {responsive?.showSchool ? <CanvasTable.Cell className="hidden md:table-cell">
                    {schools || "—"}
                  </CanvasTable.Cell> : null}
                  {responsive?.showRole ? <CanvasTable.Cell className="hidden whitespace-normal lg:table-cell">
                    {roles || "—"}
                  </CanvasTable.Cell> : null}
                  <CanvasTable.Cell>
                    <StatusBadge
                      kind="member"
                      value={effectiveStatus}
                      label={effectiveStatus === "active" ? t("active") : t("suspended")}
                    />
                  </CanvasTable.Cell>
                  <CanvasTable.Cell className="text-right">
                    <RowActions
                      label={tm("actionsFor", { name: member.displayName })}
                      items={[
                        { label: tm("viewProfile"), href },
                        { label: tm("copyEmail"), onSelect: () => copyEmail(member.email) },
                      ]}
                    />
                  </CanvasTable.Cell>
                </CanvasTable.Row>
              );
            })}
          </CanvasTable.Body>
        </CanvasTable>
          )}
        </CanvasResponsive>
        {!loading && !error && page?.items.length === 0 ? (
          <div className="p-6">
            <EmptyState title={t("empty")} />
            {Object.values(committedFilters).some(Boolean) ? <div className="mt-4 flex justify-center">
              <Button variant="outline" onClick={() => {
                const cleared = { query: "", status: "", roleId: "", kind: "" };
                setFilters(cleared);
                void loadMembers(1, cleared);
              }}>{tm("clearFilters")}</Button>
            </div> : null}
          </div>
        ) : null}
      </DataCard>
      {loading ? (
        <RequestStatus>{t("loading")}</RequestStatus>
      ) : (
        <RequestStatus>{status}</RequestStatus>
      )}
      {options?.azureAccountAdmin ? <AccountControls scope={scope} actorId={actorId} onChanged={() => loadMembers(currentPage, committedFilters)} /> : null}
      </> : null}
      {canInvite && showInvitations && !supportLoading && !supportError ? <>
        {status ? <RequestStatus>{status}</RequestStatus> : null}
        <DataCard
          id="invitations"
          className="canvas-panel"
          title={t("invitations")}
          description={invitationId ? undefined : `${scopeLabel(scope, options?.branches ?? [])} · ${tm("invitationsDescription")}`}
        >
          {invitations.length ? (
            <CanvasResponsive query={{ phone: { maxWidth: "39.99rem" }, tablet: { minWidth: "40rem", maxWidth: "47.99rem" }, desktop: { minWidth: "48rem" } }}
              props={{ phone: { showSchool: false, showStatus: false }, tablet: { showSchool: false, showStatus: true }, desktop: { showSchool: true, showStatus: true } }}>
              {(responsive) => (
            <CanvasTable layout="fixed" caption={() => t("invitations")} hover>
              <CanvasTable.Head>
                <CanvasTable.Row className="hover:bg-transparent">
                  <CanvasTable.ColHeader id="admin-members-col-5">{t("email")}</CanvasTable.ColHeader>
                  {responsive?.showSchool ? <CanvasTable.ColHeader id="admin-members-col-6" className="hidden md:table-cell">{t("school")}</CanvasTable.ColHeader> : null}
                  {responsive?.showStatus ? <CanvasTable.ColHeader id="admin-members-col-7" className="hidden sm:table-cell">{t("status")}</CanvasTable.ColHeader> : null}
                  {responsive?.showStatus ? <CanvasTable.ColHeader id="admin-members-col-8" className="hidden sm:table-cell">{tm("expiresColumn")}</CanvasTable.ColHeader> : null}
                  <CanvasTable.ColHeader width={responsive?.showStatus ? "14rem" : "3rem"} id="admin-members-col-9" className="w-12 text-right sm:w-auto">
                    <span className="sr-only">{tm("invitationActions")}</span>
                  </CanvasTable.ColHeader>
                </CanvasTable.Row>
              </CanvasTable.Head>
              <CanvasTable.Body>
                {invitations.map((invitation) => (
                  <CanvasTable.Row key={invitation.id}>
                    <CanvasTable.Cell className="min-w-0 max-w-64 font-medium">
                      <span className="block whitespace-normal [overflow-wrap:anywhere]">{invitation.email}</span>
                      <span className="block whitespace-normal text-xs text-muted-foreground">
                        {invitation.roleId ? roleName(invitation.roleId, options?.roles.find((role) => role.id === invitation.roleId)?.name ?? invitation.roleId) : t("noRole")}
                      </span>
                      {!responsive?.showSchool ? <span className="block whitespace-normal text-xs text-muted-foreground">{branchName(invitation.branchId)}</span> : null}
                      {!responsive?.showStatus ? <span className="block whitespace-normal text-xs text-muted-foreground">{t("expires", { date: format.dateTime(new Date(invitation.expiresAt), { dateStyle: "medium" }) })}</span> : null}
                      {!responsive?.showStatus ? <span className="mt-2 block"><StatusBadge kind="invitation" value={invitation.status} /></span> : null}
                    </CanvasTable.Cell>
                    {responsive?.showSchool ? <CanvasTable.Cell className="hidden md:table-cell">{branchName(invitation.branchId)}</CanvasTable.Cell> : null}
                    {responsive?.showStatus ? <CanvasTable.Cell className="hidden sm:table-cell">
                      <StatusBadge kind="invitation" value={invitation.status} />
                    </CanvasTable.Cell> : null}
                    {responsive?.showStatus ? <CanvasTable.Cell className="hidden tabular-nums text-muted-foreground sm:table-cell">
                      {format.dateTime(new Date(invitation.expiresAt), { dateStyle: "medium" })}
                    </CanvasTable.Cell> : null}
                    <CanvasTable.Cell className="text-right">
                      {invitation.status === "accepted" || invitation.status === "revoked" ? null : !responsive?.showStatus ? <span>
                        <RowActions label={`${tm("invitationActions")}: ${invitation.email}`} items={[
                          ...(invitation.status === "pending" ? [{ label: t("revoke"), disabled: invitationAction !== null, onSelect: () => setPending({ action: "revoke", invitation }) }] : []),
                          { label: t("reissue"), disabled: invitationAction !== null, onSelect: () => setPending({ action: "reissue", invitation }) },
                        ]} />
                      </span> : <span className="inline-flex flex-wrap justify-end gap-2">
                        {invitation.status === "pending" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setPending({ action: "revoke", invitation })}
                            disabled={invitationAction !== null}
                          >
                            {t("revoke")}
                          </Button>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPending({ action: "reissue", invitation })}
                          disabled={invitationAction !== null}
                        >
                          {t("reissue")}
                        </Button>
                      </span>}
                    </CanvasTable.Cell>
                  </CanvasTable.Row>
                ))}
              </CanvasTable.Body>
            </CanvasTable>
              )}
            </CanvasResponsive>
          ) : (
            <div className="p-6">
              <EmptyState title={invitationId ? tm("unavailable") : tm("invitationsEmpty")} />
            </div>
          )}
        </DataCard>
        {pending ? <ConfirmationDialog
          open busy={invitationAction !== null}
          title={t(pending.action)}
          description={tm(pending.action === "reissue" ? "confirmReissue" : "confirmRevoke", {
            email: pending.invitation.email, school: branchName(pending.invitation.branchId),
          })}
          onConfirm={() => void confirmInvitation()}
          onCancel={() => { setPending(null); setMutationError(""); }}
        >
          {mutationError ? <p role="alert" className="text-sm text-destructive">{mutationError}</p> : null}
        </ConfirmationDialog> : null}
      </> : null}
      {canInvite ? (
        <Sheet open={inviteOpen} onOpenChange={changeInviteOpen}>
          <SheetContent showCloseButton={!inviteUrl && invitationAction === null} closeLabel={tm("closeSheet")} className="w-full sm:max-w-md">
            <SheetHeader className="pr-12">
              <SheetTitle>{t("inviteMember")}</SheetTitle>
              <SheetDescription>{inviteUrl ? tm("linkDescription") : tm("inviteDescription")}</SheetDescription>
            </SheetHeader>
            <form onSubmit={createInvitation} className="flex min-h-0 flex-1 flex-col gap-4">
              <div className="grid gap-4 overflow-y-auto px-6">
                {!inviteUrl ? <>
                <CanvasTextInput label={t("inviteEmail")} maxLength={254} name="email" type="email" required autoComplete="off" />
                <label className="grid gap-1.5 text-sm font-medium leading-normal">
                  {t("inviteSchool")}
                  <NativeSelect required
                    name="branchId"
                    wrapperClassName="w-full"
                    defaultValue={scope.kind === "branch" ? scope.branchId : options?.branches[0]?.id}
                  >
                    {options?.branches.map((branch) => (
                      <NativeSelectOption key={branch.id} value={branch.id}>
                        {branch.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </label>
                <label className="grid gap-1.5 text-sm font-medium leading-normal">
                  {t("inviteRole")}
                  <NativeSelect name="roleId" wrapperClassName="w-full">
                    <NativeSelectOption value="">{t("noRole")}</NativeSelectOption>
                    {options?.roles
                      .filter((role) => role.scopeKind === "branch" && !role.id.startsWith("legacy"))
                      .map((role) => (
                        <NativeSelectOption key={role.id} value={role.id}>
                          {role.builtIn ? roleName(role.id, role.name) : role.name}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </label>
                </> : (
                  <div className="grid gap-2 rounded-md border border-border bg-muted/50 p-3">
                    <p className="text-sm font-medium leading-normal">{tm("oneTimeLink")}</p>
                    <a href={inviteUrl} className="break-all text-sm leading-normal text-foreground underline underline-offset-4">
                      {inviteUrl}
                    </a>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="justify-self-start"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(inviteUrl);
                          setInviteStatus(tm("copied"));
                        } catch { setInviteStatus(tm("copyManually")); }
                      }}
                    >
                      {t("copyLink")}
                    </Button>
                  </div>
                )}
                <RequestStatus>{inviteStatus}</RequestStatus>
              </div>
              <SheetFooter className="flex-row flex-wrap justify-end">
                <SheetClose asChild>
                  <Button variant="outline" disabled={invitationAction !== null}>{inviteUrl ? tm("closeSheet") : t("cancel")}</Button>
                </SheetClose>
                {!inviteUrl ? <Button type="submit" disabled={invitationAction !== null || !options?.branches.length}>
                  {invitationAction === "create" ? t("loading") : t("sendInvite")}
                </Button> : null}
              </SheetFooter>
            </form>
          </SheetContent>
        </Sheet>
      ) : null}
    </section>
  );
}
