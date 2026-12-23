-- Additive, repeatable upgrade for databases created with prisma db push.
-- Preserve legacy pricing on existing rows. New quotes explicitly opt in or out.
BEGIN;
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "applyGst" BOOLEAN;
ALTER TABLE "projects" ALTER COLUMN "applyGst" SET DEFAULT false;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "startTime" VARCHAR(5);
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "endTime" VARCHAR(5);
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "requirements" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "event_assignments" ALTER COLUMN "role" TYPE VARCHAR(1000);
COMMIT;
