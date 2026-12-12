# Academy Files Stage 4 acceptance checklist

This checklist is a runbook for an **isolated Academy/Files pair only**. It does not grant access to an environment or enable writes. Do not use the production Files endpoint for acceptance. Academy's existing `ACADEMY_FILES_ASSIGNMENT_*` adapter covers private standalone assignment PDFs. The public Studio resource pilot `files-stage4-pilot` uses the separate `ACADEMY_FILES_PILOT_*` adapter and the Files v1 release/hold API. Keep the private assignment reader and its credentials separate.

## Preflight

- Record the exact Academy and Files revisions and verify they belong to the isolated environment pair.
- Set `ACADEMY_FILES_ORIGIN_MODE=preview` and `ACADEMY_FILES_PREVIEW_ORIGIN` to the approved HTTPS Files preview host. The default Files host is pinned to production; Vercel preview rejects an omitted preview mode. Only `*.azurestaticapps.net` is accepted by default. For a product-owned preview hostname, configure the exact matching `ACADEMY_FILES_PREVIEW_HOSTNAME` after it has been approved. Production mode never selects the preview origin.
- Obtain explicit operator authorization and isolated synthetic identities for a learner, unrelated learner, wrong-school learner, and assigned grader. Include a signed-out browser context.
- Configure Academy's `ACADEMY_FILES_ASSIGNMENT_COURSE_ID`, `ACADEMY_FILES_ASSIGNMENT_ITEM_ID`, service token and proof key for that isolated Files deployment. Configure the matching service grant and proof key in Files. Keep production `ACADEMY_FILES_ASSIGNMENT_WRITES_ENABLED=false`.
- Use a synthetic PDF no larger than 4 MiB; record SHA-256 and byte length. Do not put credentials, user emails, tokens, proof keys or signed URLs in the evidence.
- Confirm the normal Academy media route is used. Do not call Files directly as a learner or grader.
- Academy server requests authenticate to Azure Files with the same scoped Files token in `Authorization` and `X-Files-Service-Authorization`; neither header carries the learner's or Studio user's credential. Redirects remain rejected.

## Private assignment reader

1. As the learner, upload the fixture to the selected standalone assignment. Confirm the Academy journal has one operation, the Files record has the same source binding and digest, and Academy's media asset references the returned Files ID.
2. Interrupt the response after Files accepted the upload, then retry with the same operation and bytes. Confirm one Files record and one Academy asset result, with the same ID and digest.
3. Replace the attachment in a new submission revision. Confirm the new revision points to the new file and the earlier submission still resolves to its original file.
4. Download through Academy as the learner and assigned grader. Compare exact bytes and SHA-256 with the fixture. Attempt access signed out, as an unrelated learner, and as a wrong-school grader; each must receive no file bytes. Confirm denied requests do not reach the Files download endpoint.
5. Detach a draft selection and confirm submitted historical references remain readable. With writes disabled in this isolated deployment, repeat both learner and grader reads for Files-backed and legacy fixtures.
6. Deploy the recorded dual-reader rollback revision in isolation and repeat reads of both provider types. Record the exact revision and evidence before proceeding.

## Public Studio resource pilot

Configure `ACADEMY_FILES_PILOT_RESOURCE_ID=files-stage4-pilot`, `ACADEMY_FILES_PILOT_WRITES_ENABLED=false`, and the Academy service token with `files:write`, `releases:draft`, `releases:read`, and `releases:hold` scopes. These controls are independent from the private assignment pilot. Start with writes disabled and only enable them on the isolated pair after verifying revision and service identity.

1. In Studio, submit one synthetic PDF for Files review. Confirm the resource journal binds one operation ID, source reference `academy/resource/files-stage4-pilot`, immutable file ID, byte count and SHA-256. Retry an interrupted upload with the same file and filename; confirm Files returns the same result.
2. After a Files publisher approves the release, verify the canonical signed-out Academy resource shows the PDF link and the Files open route returns exact fixture bytes and digest.
3. Use **Withdraw public PDF** in Studio. Confirm the original Files URLs return 404 and that retrying the hold after a lost response keeps the version held. To remove the Academy page from public access, create a revision with **Selected branches**, choose only the synthetic school and submit it for Central review. Verify that approval blocks on a pending Files review or failed hold. After approval, confirm the signed-out Academy resource API returns 404 and the intended school retains access.
4. Republish the resource only after an authorized publisher decision and a new Files release version. Do not reuse the withdrawn/held version.
5. Verify rollback retains the compatibility reader, record exact Academy/Files revisions, and keep the write flag disabled until the hosted acceptance evidence is reviewed.

## Record

Record environment names (not credentials), Academy/Files revisions, synthetic fixture digest/length, role outcome matrix, retry record count, replacement and detach relationships, withdrawal result, rollback revision, operator, timestamp and unresolved items. Keep raw URLs, identity details and service credentials out of broadly shared evidence.

## Next Academy workflows

Keep the dedicated private assignment adapter as-is until its hosted gate passes. The Files record-lifecycle v1 adapter is a separate future migration: it requires environment capability opt-in, proof headers and target binding, a source transaction followed by Files confirmation, and separate current versus historical reads. Do not route assignment, exam or quiz bytes through the generic upload endpoint or fall back to unscoped routes after a denial.

Inventory from the Academy source tree, in a safe migration order:

1. **Public Studio resource PDFs:** the `files-stage4-pilot` release/hold adapter is the narrow initial public workflow. Keep the existing resource attachment list and reader available for compatibility.
2. **Studio content assets:** course drafts and published course versions, resource attachments, question-bank versions, and project covers are managed through the media library and existing ownership checks. Inventory their read/write/delete relationship semantics before choosing record types and source revisions.
3. **Learner assessment files:** standalone assignments, inline assignment blocks, exam upload responses, and quiz `upload_answer` bindings have separate grading and history rules. Keep exam/quiz assessment authorization intact; define current versus historical access and detach behavior before migration.
4. **Account and generated files:** avatars, certificate PDFs, course/runtime-generated artifacts and export downloads have different owners, retention, or regeneration rules. Treat generated files as reproducible outputs where possible and verify current consumers before moving bytes.

For each later workflow, first pin the exact Academy/Files revisions and service capabilities, then add a synthetic fixture adapter test for digest, retry, source confirmation, replacement CAS, detachment, historical access, wrong-record denial and legacy compatibility. Hosted acceptance remains a separate gate.
