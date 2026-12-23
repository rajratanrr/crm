# Employee access

## What changes at rollout

The owner keeps the full CRM. Each non-owner, including a manager, signs in to a restricted workspace. The first upgrade starts with staff access suspended. A staff login can see its own account identity but receives no business records until the owner activates access, links the account to an active employee and saves permissions.

All old sessions must sign in again. Pausing a login, changing its employee link, resetting its password, or signing out invalidates that login's existing sessions. Saving a permission change takes effect on the next API request. Open staff workspaces check for changes every 15 seconds while active and on return to the tab.

## Before enabling access

1. Test on a private staging instance first. Check that each active OWNER account belongs to an actual owner. Every active owner must finish two-step setup before activation. Keep the site private during initial enrollment, especially if previous login details were shared.
2. Take a current encrypted production database backup and verify a restore in a separate database. Keep a copy of the running release and its configuration in secure storage. A Git snapshot only contains code.
3. Replace the database credentials and JWT signing secret from older repository history. Set `DATABASE_URL` and `DIRECT_URL` to the correct pooled and direct connections for the **same** database. Use fresh, independent random values for `JWT_SECRET` and `ACCESS_MFA_KEY` of at least 32 characters each. Keep these server-side. Back up the MFA key securely alongside your recovery plan. Changing it prevents verification of already enrolled authenticator codes.
4. Configure `FRONTEND_URL` and `VITE_API_URL` for the same environment. Check the service settings directly when upgrading an existing Render service. Deploy the backend first with traffic restricted, then its matching frontend. Avoid serving the old API to the new client. Render auto-deployment may start on a merge to the linked branch.
5. From `backend`, run `npm ci`, `npm run build` and `npm run db:upgrade`. The existing `npm start` and `npm run dev` hooks also run this repeatable upgrade. The access migration adds tables and a session version to users. Never reset or reseed a live database. For a **new empty installation only**, initialize the schema, supply `INITIAL_OWNER_EMAIL` and `INITIAL_OWNER_PASSWORD` (at least 14 characters, up to 72 bytes), run `npm run db:seed` once, then remove the bootstrap variables. Build the frontend with `npm ci` and `npm run build` from `frontend`.

## Owner checklist

1. Open **Settings → Employee access**. Select **Set up two-step sign-in**. Confirm the current password, add the setup key to an authenticator app, choose a new unique password and enter the six-digit code. Store the single-use recovery code privately. Wait for the next authenticator code, then verify a fresh owner login in a separate browser.
2. Create staff logins under **Settings**. Use **Reset password** in Employee access for existing shared or demo logins. Give each person unique credentials privately. Pause unused accounts. Never share owner credentials.
3. Select one login at a time and verify the crew profile by email and ID. Changing the link clears the draft for both departments. Select Wedding or Fashion, then a preset, or tick the individual actions. The job title alone grants nothing. The other department remains unchanged.
4. Prefer **Assigned**. **All records** broadens just that section and department. Removing View clears the row. Use **Preview as** to review the draft, including which records would appear. Preview is read-only and can show eligible records during suspension. Confirm **Review changes** with your password. A stale revision is rejected.
5. Use **Manage assigned work** to link individual records. These changes apply immediately. Events and bookings follow crew assignments, tasks follow the assigned employee, and leads follow the assigned login. Older deliverable notes containing a name are insufficient. Link the deliverable by ID. A project can also be visible through a linked task, event or deliverable. Removing one assignment leaves any other qualifying assignments in effect.
6. Begin with one reviewed login and leave the others unlinked or paused. **Activate staff access** enables every reviewed, active and linked login at once. Test in a separate browser. A photographer should see assigned shoots, update personal task status and have no access to owner settings or financial records. Confirm the manager can book crew while financial reports remain locked. Expand in small groups.

## Limits and temporary access

- Staff use a purpose-built workspace with a narrower set of fields than the full CRM. The original aggregate APIs and account controls are owner-only. The server checks department, assignment, action and acceptable fields on reads and writes. Staff cannot issue refunds, permanently delete records or release final deliverables. Assign permission can remove crew bookings and work assignments.
- Adding a project requires Client records view. Adding a shoot, task or deliverable requires Project details view. Assignment controls show permitted staff names. Payment and draft invoice forms show relevant booking or agreement identifiers. Grant access to client contacts separately. A receipt report shows totals for its own record scope.
- **Requests** permits a phone number for one assigned shoot. The owner may decline, approve or revoke it. An approved number appears only on the shoot date, ending at 6 PM India time. A temporary number is excluded from calendar exports. Revoking the exception leaves any separately granted Client contacts access unchanged.
- Keep private details out of free-text briefs, task descriptions and shared files. Permission changes cannot recall copies, exports or screenshots. Manage third-party file sharing in the file provider too.
- **Activity** shows the latest 150 recorded access decisions and workspace changes. It is not a complete log of every read or every legacy owner action.

## Recovery and rollback

| Situation | Action |
| --- | --- |
| Wrong permission set | Go to **Activity → Review changes → Restore previous rules as draft**. Verify the person, department and record scope, then save. Work links, previous exports and business edits are separate. |
| One employee needs to lose access | Choose **Pause login**. This ends sessions and temporary grants. Resume deliberately after review. |
| Stop staff access for everyone | Choose **Suspend all staff**. This preserves rules and business data, ends staff sessions and revokes temporary requests. The owner can still work. |
| Owner panel is unavailable | Set `ACCESS_LOCKDOWN=1` on every backend instance and restart. This overrides the stored switch. Removing the override restores its previous setting. Keep it in place until you have checked the stored state. |
| Lost authenticator | Use the owner password plus the saved recovery code in the code field. Recovery suspends staff and consumes the code. Enroll again before reactivation. If both the authenticator and recovery code are unavailable, keep the deployment private and use your verified backup and administrator recovery process. |

### Returning to the earlier code

For this local implementation, `main` and `backup/pre-employee-access-446f00c` point to the pre-change revision `446f00c`. With a clean working tree and stopped servers, use `git switch backup/pre-employee-access-446f00c` to inspect it. Use `git switch feature/owner-employee-access` to return. The private local bundle in `.git/recovery/pre-employee-access.bundle` contains old configuration history. Keep it private.

**Do not simply redeploy the old code to an active database.** It lacks the new staff rules, session checks and owner two-step sign-in. Prefer suspending staff on the new release. If a full application rollback is unavoidable after rollout, use this sequence.

1. Stop application traffic and workers. Verify a working owner password and take a fresh database backup. Use an encrypted connection to the intended database. Keep a copy of this guide and the fallback SQL before switching code.
2. From the new repository root, run `psql -v ON_ERROR_STOP=1 -f backend/prisma/rollback/employee-access.sql` with PostgreSQL connection variables set to the target. This separate manual transaction requires an active owner. It suspends access, revokes temporary requests and pauses non-owner accounts. It records which logins were paused. It leaves business data and the additional permission tables intact.
3. Rotate the JWT signing secret to invalidate old tokens. Deploy matching prior frontend and backend builds with current secrets supplied securely. Do not reuse old tracked Render credentials or apply a schema reset. Restrict the previous release to owners. Confirm staff login is denied and owner records are visible before reopening access.
4. To return, redeploy the new builds with the preserved MFA key, run the repeatable upgrade and verify owner two-step sign-in. Review the **Paused for rollback** entries and resume selected staff logins manually. Activate only after review. Avoid restoring an older database over newer business transactions.

### Local verification

Use separate empty disposable PostgreSQL databases initialized from the current schema. Backend tests require `TEST_DATABASE_URL` on localhost with a database name ending in `_test`. Set `CRM_ACCESS_TEST_URL` and `CRM_FINANCE_TEST_URL` to separate loopback databases named `crm_permissions_test_1` and `crm_finance_test_1` respectively. Use the form `postgresql://local_test_user@127.0.0.1:PORT/DATABASE` for both. Set `DATABASE_URL` and `DIRECT_URL` to the isolated test instance. Run `npm test` from each application directory. The two integration suites leave fixtures in their disposable databases, so use fresh databases for each run.
