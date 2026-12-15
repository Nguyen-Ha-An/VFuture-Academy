# Academy invitation email

Deploy the Azure core Functions package including sendInvitation before activating the web change. Keep the existing managed identity, ACS verified sender and EmailState table. Verify anonymous requests to POST /api/invitations/send are rejected. Create a dedicated function-level key scoped to sendInvitation. Never use a host or master key.

Configure only the Vercel production server with ACADEMY_INVITATION_FUNCTION_HOST (the Function App hostname without scheme or path) and ACADEMY_INVITATION_FUNCTION_KEY (sensitive). Redeploy with NEXT_PUBLIC_APP_URL set to https://academy.vfuturelabs.org. Previews and unconfigured deployments retain private link sharing. To disable submission, remove the key from production, redeploy and revoke it in Azure.

With authorized disposable inboxes, create a teacher invitation and a school administrator invitation from an authorized central account. Check Vietnamese and English, verify receipt, reject a mismatched account, and accept with the invited account. Reissue a pending invitation and check the old link fails. Never log request bodies, keys, recipients or links. A 202 means ACS accepted submission. Check receipt separately. On timeout or rejection, share the link privately before closing the sheet. Reissuing invalidates the earlier link.

## Acceptance rollout

Before deploying the web route, apply migration 76 (20261215000100_verified_invitation_acceptance.sql) after confirming the deployed ledger through 75. Use the Azure-transformed SQL on Azure. Check service-only execute grants and refresh the PostgREST schema cache. The earlier two-argument service function remains available for web rollback.

Test a mapped Google account with a missing stored address using the verified session address. Check that its UUID and stored address remain unchanged. Reject a different session address and any address already bound to another Academy account. After acceptance, confirm Teaching or Admin opens with the assigned school permissions and that a second redemption fails.

## Lookup indexes

Apply 77 (`20261215000200_invitation_lookup_indexes.sql`) after 76 in the same Azure release transaction. The transformed email index targets `academy_identity.users`. The two pending-list indexes exclude accepted and revoked invitations. Check existing index definitions, table sizes, backup coverage and lock availability before applying. Use a short lock timeout and abort the transaction on contention. Check both service-only RPCs and all three valid indexes before web promotion. The indexes are compatible with web rollback.
