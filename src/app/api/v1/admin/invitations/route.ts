import { z } from 'zod';
import { randomBytes, createHash } from 'node:crypto';
import { withHandler, ok, parseBody } from '@/lib/api';
import { invitationResponse } from '@/features/admin/invitation-email';
import { getAdminContext, assertRequestScope, assertSameOrigin } from '@/features/admin/context';
import { managementRead, managementWrite } from '@/features/admin/management';
import { InvitationSchema } from '@/features/admin/management-schemas';
import type { ManagedInvitation } from '@/features/admin/management-contracts';
export const GET=withHandler(async request=>{
  const context=await getAdminContext();assertRequestScope(context,request);
  const id = new URL(request.url).searchParams.get('invitationId');
  const invitations = id === null ? await managementRead(context, 'invitations')
    : await managementRead(context, 'invitationById', { invitationId: z.uuid().parse(id) });
  return ok(invitations,{headers:{'Cache-Control':'private, no-store'}});
});
export const POST=withHandler(async request=>{
  assertSameOrigin(request);const context=await getAdminContext();assertRequestScope(context,request);
  const input=await parseBody(InvitationSchema,request,{maxBytes:4096});
  const token=randomBytes(32).toString('base64url');
  const invitation=await managementWrite<ManagedInvitation>(context,'invitation.create',{...input,tokenHash:createHash('sha256').update(token).digest('hex')});
  return ok(await invitationResponse(request, invitation, token),{status:201,headers:{'Cache-Control':'private, no-store'}});
});
