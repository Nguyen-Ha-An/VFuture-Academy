# Personal ChatGPT connections to Studio

Set both Academy backend selectors to azure and STUDIO_MCP_PROVIDER=academy on the production Vercel project only. The existing Entra API and Supabase paths remain separate. Never reuse web, PostgREST or Entra credentials as MCP tokens.

## Release

1. Check the current Azure ledger through 77, backup window and prior deployment. Apply the additive Azure suffix `src/lib/identity/studio-oauth.sql` once through the private migration job in a transaction. Check the service-only RPC grants, record the file digest and reload PostgREST. Do not replay the entire schema.
2. Deploy disabled with MCP_RESOURCE_URL=https://academy.vfuturelabs.org/api/mcp, NEXT_PUBLIC_APP_URL=https://academy.vfuturelabs.org, MCP_SESSION_CHECK=1, no browser origins, a new dedicated 32-byte random hex STUDIO_MCP_PREPARATION_PROOF_SECRET and MCP_TESTER_USER_IDS set to verified Academy UUIDs for the owner and isolated reviewer and editor. Never put tokens, callback parameters, user content or secrets in logs, analytics or receipts. Check proxy and deployment log settings.
3. Enable STUDIO_MCP_ENABLED=1 only for that pilot. Confirm both protected-resource paths and /.well-known/oauth-authorization-server, a 401 challenge on unauthenticated JSON POST and denial for all non-testers. Check disabled rollback returns 404 on discovery and MCP before restoring the pilot.
4. On two eligible personal ChatGPT accounts add VF Studio from Plugins with OAuth and CIMD, install, connect and approve using Academy. Check whoami, list_courses, get_course_outline, get_item, get_authoring_schema and get_authoring_guide against a synthetic course. Confirm reviewer redaction, denied foreign scope and no writes. As editor run validate_item and prepare_import, paste into Studio and confirm the single item manually, then verify_import. Compare draft hashes before and after each stage.
5. Confirm automatic refresh after 15 minutes, disconnect and reconnect, admin block, suspension and role withdrawal on isolated accounts. Check all account sign-in methods and denial. Retain sanitized timestamps, deployment SHA and results. If either real connection fails keep the restriction. After acceptance remove MCP_TESTER_USER_IDS entirely, redeploy, verify canonical routing and monitor metadata-only errors, latency and throttling for 48 hours. To roll back disable MCP and redeploy, leaving grant storage intact. Revoke affected grants before re-enabling.

## Contract

The Academy origin issues opaque studio.read tokens only for /api/mcp. The pinned [ChatGPT client](https://chatgpt.com/oauth/client.json) uses S256 and signed RS256 client assertions. No dynamic registration or shared user secret. /api/v1/oauth/authorize starts a ten-minute browser-bound request and redirects to Studio for explicit consent. Approval issues a two-minute single-use code. /api/v1/oauth/token rotates refresh tokens within the original 30-day window. Reuse revokes the connection. /api/v1/oauth/revoke and Connected apps revoke immediately. Each connection has its own identifier used by the account UI. Admin blocking is independent of revocation. Existing course permissions still apply on every request.

Account eligibility and the actual ChatGPT flow must be tested separately from local verification. See [OpenAI authentication](https://developers.openai.com/plugins/build/auth).
