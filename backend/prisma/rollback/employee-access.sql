-- Manual, owner-only fallback for a deployment that must run the previous app.
-- Stop traffic and take a backup first. Rotate JWT_SECRET before restarting.
-- This file is deliberately excluded from prestart, predev and db:upgrade.
BEGIN;
LOCK TABLE "users" IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM "users" WHERE role = 'OWNER' AND "isActive") THEN
    RAISE EXCEPTION 'An active owner is required for a safe fallback';
  END IF;
END $$;

INSERT INTO "access_switch" ("id", "enabled") VALUES (1, false)
ON CONFLICT ("id") DO UPDATE SET "enabled" = false;

UPDATE "phone_requests" SET "status" = 'REVOKED'
WHERE "status" IN ('PENDING', 'APPROVED');

WITH paused AS (
  UPDATE "users"
     SET "isActive" = false, "sessionVersion" = "sessionVersion" + 1
   WHERE "role" <> 'OWNER' AND "isActive"
   RETURNING "id", "name"
)
INSERT INTO "access_log" ("id", "actorId", "actor", "subject", "action", "details")
SELECT gen_random_uuid()::text, 'maintenance', 'Maintenance', "name",
       'Paused for rollback', jsonb_build_object('userId', "id")
FROM paused;

COMMIT;
