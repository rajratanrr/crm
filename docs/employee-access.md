# Employee access

## What changes at rollout

The owner keeps the full CRM. Each non-owner, including a manager, signs in to a restricted workspace. The first upgrade starts with staff access suspended. A staff login can see its own account identity but receives no business records until the owner activates access, links the account to an active employee and saves permissions.

Owners and employees use their own email and current password. Upgrading preserves passwords, crew links, saved permissions and the existing staff access switch. No second code or password reset is required. Pausing a login, changing its employee link, resetting its password, or signing out invalidates that login's existing sessions. Saving a permission change takes effect on the next API request. Open staff workspaces check for changes every 15 seconds while active and on return to the tab.

## Before enabling access

1. Test on a private staging instance first. Check that each active OWNER account belongs to an actual owner. Each owner should use a unique password stored privately. Change any password that was shared.
2. Take a current encrypted production database backup and verify a restore in a separate database. Keep a copy of the running release and its configuration in secure storage. A Git snapshot only contains code.
3. Replace the database credentials and JWT signing secret from older repository history. Set `DATABASE_URL` and `DIRECT_URL` to the correct pooled and direct connections for the **same** database. Use a random server-side signing secret of at least 32 characters. The previous authenticator table is unused and remains in place for rollback. Keep previous deployment settings private.
4. Configure `FRONTEND_URL` and `VITE_API_URL` for the same environment. Check the service settings directly when upgrading an existing Render service. Deploy the backend first with traffic restricted, then its matching frontend. Avoid serving the old API to the new client. Render auto-deployment may start on a merge to the linked branch.
5. From `backend`, run `npm ci`, `npm run build` and `npm run db:upgrade`. The existing `npm start` and `npm run dev` hooks also run this repeatable upgrade. The access migration adds tables and a session version to users. Never reset or reseed a live database. For a **new empty installation only**, initialize the schema, supply `INITIAL_OWNER_EMAIL` and `INITIAL_OWNER_PASSWORD` (at least 14 characters, up to 72 bytes), run `npm run db:seed` once, then remove the bootstrap variables. Build the frontend with `npm ci` and `npm run build` from `frontend`.

## Owner checklist

1. Sign in with your existing email and password. If you need to change your own password, choose **Business Settings → Change my password**. Enter the current password and choose a new one with at least 15 characters. This signs you out on all devices. For routine access changes you only need your signed-in owner session.
2. Create staff logins under **Settings**. Use **Reset password** in Employee access for existing shared or demo logins. Give each person unique credentials privately. Pause unused accounts. Never share owner credentials.
3. Select one login at a time and verify the crew profile by email and ID. Changing the link clears the draft for both departments. Select Wedding or Fashion, then a preset, or tick the individual actions. The job title alone grants nothing. The other department remains unchanged.
4. Tick **Project details → View** to show all project names, numbers and statuses in the chosen department. **Assigned briefs** keeps other projects' briefs private. **All briefs** lets the employee read every brief. In other sections, **Assigned** limits the list to linked records and **All records** shows the department. Removing View clears a row. Use **Preview as** to check the draft, then **Review changes → Save permissions**. Saving while staff access is off keeps it off.
5. Select **Assign projects**, search by name or number and select **Assign**. Use **Manage assigned work** to link other records, including deliverables previously tagged only by name. Links take effect immediately. Keep the crew profile set to the person who owns this login.
6. Begin with one reviewed login and leave the others unlinked or paused. Select **Activate staff access**, check the list, then select **Confirm activation**. This enables every active and linked login with saved permissions at once. Test in a separate browser. A photographer should see assigned shoots, update personal task status and have no access to owner settings or financial records. Confirm the manager can book crew while financial reports remain locked. Expand in small groups.

## Working on projects

- **All projects** lists the department. **Assigned to me** filters the list. This applies to existing and new Project details permissions. Employees need a linked, active profile and View in each department. Contact details and finance still require separate permissions.
- A direct project link, a non-cancelled crew booking on a non-cancelled event, an assigned task or a linked deliverable counts as an assignment. **Remove link** removes the direct link only. Check the other assignments if a project still shows as assigned. Cancelled projects stay read-only.
- A project assignment permits only the actions the owner ticked. For example, ticking **Edit** allows changes to assigned project details. A task limited to **Assigned** still requires that specific task assignment. **Add** on Project details allows creating a new project and links the creator automatically. Clear **Add** if the owner will create all projects.
- Department-wide visibility never authorizes changes to an unassigned project. The same check applies to bookings, tasks, shoots, deliverables, payments, draft invoices and individual project-related exports. Staff cannot give themselves access by adding or assigning work on another project. The owner retains full access.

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
| Employee has no sections | Check the switch, their crew profile and their saved View permissions. Have the employee refresh the workspace. |

### Returning to the earlier code

For a rollback of password-only sign-in, redeploy both applications at the matching previous revision (`2eefacb`) with its original private server settings. The previous build requires its authenticator configuration and any previously enrolled owners will need their original codes. Review staff activation before rollback. No schema reset, account reset or database restore is required.

For a separate rollback to a version **before employee permissions**, keep traffic stopped and verify backups first. Use the manual fallback in `backend/prisma/rollback/employee-access.sql` and rotate the signing secret before restarting. That older version lacks staff restrictions, so restrict access to the owner.

### Local verification

Use separate empty disposable PostgreSQL databases initialized from the current schema. Backend tests require `TEST_DATABASE_URL` on localhost with a database name ending in `_test`. Set `CRM_ACCESS_TEST_URL` and `CRM_FINANCE_TEST_URL` to separate loopback databases named `crm_permissions_test_1` and `crm_finance_test_1` respectively. Use the form `postgresql://local_test_user@127.0.0.1:PORT/DATABASE` for both. Set `DATABASE_URL` and `DIRECT_URL` to the isolated test instance. Run `npm test` from each application directory. The two integration suites leave fixtures in their disposable databases, so use fresh databases for each run.
