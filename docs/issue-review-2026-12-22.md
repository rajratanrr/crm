# CRM issue review — 22 December 2026

The requested review and fixes are implemented in the shared application source. Both production builds and all 18 regression tests pass. Changes have not been deployed, and the live database has not been changed.

## Evidence and findings

All four pages of each PDF were extracted and visually inspected. The 21-second video was reviewed through frames covering the recording; no audio-based conclusions were used. The attachments supplied issue evidence; the user's request defined the work to check and fix those issues.

| Source | Reported issue | Finding and resulting behavior |
| --- | --- | --- |
| `Crm edits_261029_183106.pdf`, page 1 | `+more` does not reveal the remaining events | Present in the wedding calendar; calendar data could also stop at the first API page. Wedding and master calendars now share one implementation, load every event, and open the complete selected day's schedule in a scrollable dialog. |
| Same, page 1 | Calendar labels should show project names | Events now use their linked project name. The ceremony name remains available in the day's details. |
| Same, page 2 | Deliverables need search | Missing from the wedding deliverables page. Search now covers project, client, deliverable, notes and assigned crew, reveals matching items, and provides clear and no-results controls. The existing global deliverables search is retained. |
| Same, page 3 | Separate employee login credentials | Account creation and independent logins already existed. Fixed the frontend's six-character password allowance against the backend's eight-character minimum, the hardcoded localhost login URL, and account-management controls that did not match permissions. |
| `Notes_261106_142919.pdf`, page 1 | Remove generic New Project action | Removed from All Projects and the dashboard. Wedding and fashion project creation remain available in their respective modules. |
| Same, page 2 | Different roles for each selected employee | The booking form previously shared one role list. Each employee now has a separate multi-role selection, saved in one validated transaction. Longer role combinations fit the database column. |
| Same, page 3 | Contact, requirements and crew disappear | Fixed missing mappings and persistence. Customer phone, shoot times and role/count requirements now survive save and reload. Requirements are stored separately from named crew; editing a project preserves assignments. Project cards, the editor and calendar details display the saved data. |
| Same, page 4 | Add shoots to the studio calendar | Studio calendar previously listed rentals only. Fashion shoots now appear from their shoot date even without a rental; users can filter shoots/rentals and open the related project. The master calendar uses the same calendar data mapping. |
| `VIDEO-2026-12-22-11-29-12.mp4` | GST selection and total disappear after saving | GST was discarded by the update handler and reset by the editor. The flag now persists; an ₹8,000 shoot with GST stays ₹9,440 after repeated saves/reloads. Contract, invoice and project totals agree, without adding GST twice. Internal production/model costs no longer inflate the client bill. |

The fourth page of the first PDF contains an unspecified future note rather than a concrete acceptance criterion. It did not define an additional change.

## Shared behavior and data integrity

- Project, contract, model, advance and wedding-detail changes commit together or roll back together. A failed request leaves the wedding editor open and shows the failure instead of reporting success after a timer.
- Explicit removal lists prevent an older wedding form from deleting shoots or deliverables another employee added after the form opened. This does not introduce full conflict resolution for two people editing the same field.
- Named crew assignments and deliverable assignment annotations survive project edits. Batch crew booking validates all selected employees before saving.
- Calendar, crew, project lists and fashion details refresh from the server. Wedding data retains its existing shared-store polling. Unsaved fashion form fields are not overwritten by background refreshes.
- Shared customer, event, employee, deliverable and contract pickers fetch every page; explicitly paginated screens retain their pagination.
- Existing monetary amounts are preserved by the database upgrade. GST choices, times or requirements that the old application never stored cannot be reconstructed automatically; enter those historical values again when needed.

## Deployment

Deploy both application packages from this version. The backend needs the new columns before serving requests.

For an existing database, with the deployment's normal database environment configured:

```sh
cd backend
npm ci
npm run build
npm run db:upgrade
npm start
```

`npm start` and `npm run dev` also run `db:upgrade` automatically. The SQL in `backend/prisma/changes/20261222_issue_fixes.sql` is repeatable and adds GST, shoot times and requirements, and widens the assignment-role column. It does not reset or seed existing data. A deployment that runs `node dist/server.js` directly must run `npm run db:upgrade` first.

For the frontend:

```sh
cd frontend
npm ci
npm run build
```

Publish the resulting `frontend/dist` using the existing hosting setup. Users must load the updated frontend. The repository's configured Render backend start command uses `npm start`, so it runs the upgrade hook on deployment.

Fresh databases still require the initial schema setup before starting the backend. Do not use `db:seed` or `db:reset` as an upgrade procedure for existing data.

## Validation

| Check | Result |
| --- | --- |
| Backend production build (`npm run build`) | Passed |
| Frontend production build (`npm run build`) | Passed; existing large-bundle warning remains |
| Backend API/database regressions | 9 passed, using a separate local PostgreSQL database with synthetic records |
| Frontend component workflows | 9 passed, using React Testing Library and jsdom with mocked API responses |
| Frontend lint (`npm run lint`) | Exit code 0; repository lint warnings remain |
| Patch whitespace (`git diff --check`) | Passed |

Backend tests cover GST persistence and repeated saves, invoice/customer/finance agreement, transaction rollback, wedding details and roles, more than 20 calendar events, concurrent additions, independent employee accounts and access control, calendar merging, payment arithmetic, and repeatable database upgrades that preserve existing rows.

Frontend tests cover the complete `+more` agenda, project labels/contact/crew, wedding deliverable search, per-employee role payloads, studio/shoot filters, GST reopening, invoice tax, login creation, failed wedding saves, and absence of generic project creation. These are component tests, not visual browser tests.

Run the backend tests only against a prepared, disposable local database whose name ends in `_test`:

```sh
cd backend
TEST_DATABASE_URL='postgresql://USER@127.0.0.1:PORT/studio_crm_test' npm test
```

The test runner rejects missing or non-local test URLs. The database must have the current Prisma schema. It removes only the fixtures created by that run. To run frontend tests, use `cd frontend` followed by `npm test`.

Automatic approval review rejected opening Safari with the message “Computer Use was not approved to use Safari.” Visual browser verification therefore remains unconfirmed. No production deployment or live-data verification was performed.
