import { createHash, randomBytes } from "node:crypto";
import { ok, withHandler } from "@/lib/api";
import { env } from "@/lib/env";
import { assertRequestScope, assertSameOrigin, getAdminContext } from "@/features/admin/context";
import { managementWrite } from "@/features/admin/management";
import type { ManagedInvitation } from "@/features/admin/management-contracts";
import { routeParam } from "@/features/admin/management-schemas";

export const POST = withHandler(async (request, route) => {
  assertSameOrigin(request);
  const context = await getAdminContext();
  assertRequestScope(context, request);
  const invitationId = await routeParam(route, "invitationId");
  const token = randomBytes(32).toString("base64url");
  const inviteUrl = new URL(`/invite/${token}`, env.NEXT_PUBLIC_APP_URL).toString();
  const invitation = await managementWrite<ManagedInvitation>(context, "invitation.reissue", {
    invitationId,
    tokenHash: createHash("sha256").update(token).digest("hex"),
  });
  return ok({ ...invitation, inviteUrl }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store" },
  });
});
