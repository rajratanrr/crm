BEGIN;
-- AlterTable
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE IF NOT EXISTS "access_profiles" (
    "userId" TEXT NOT NULL,
    "employeeId" TEXT,
    "rules" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "access_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "access_switch" (
    "id" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "access_switch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "owner_factors" (
    "userId" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "lastStep" INTEGER NOT NULL,
    "recoveryHash" TEXT NOT NULL,

    CONSTRAINT "owner_factors_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "access_log" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "work_links" (
    "employeeId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "domain" "ProjectType" NOT NULL,

    CONSTRAINT "work_links_pkey" PRIMARY KEY ("employeeId","domain","section","recordId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "phone_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "domain" "ProjectType" NOT NULL,
    "shootDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "phone_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "access_profiles_employeeId_key" ON "access_profiles"("employeeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "access_log_createdAt_idx" ON "access_log"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "phone_requests_userId_status_idx" ON "phone_requests"("userId", "status");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'access_profiles'::regclass AND conname = 'access_profiles_userId_fkey') THEN
    ALTER TABLE "access_profiles" ADD CONSTRAINT "access_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'access_profiles'::regclass AND conname = 'access_profiles_employeeId_fkey') THEN
    ALTER TABLE "access_profiles" ADD CONSTRAINT "access_profiles_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'owner_factors'::regclass AND conname = 'owner_factors_userId_fkey') THEN
    ALTER TABLE "owner_factors" ADD CONSTRAINT "owner_factors_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'work_links'::regclass AND conname = 'work_links_employeeId_fkey') THEN
    ALTER TABLE "work_links" ADD CONSTRAINT "work_links_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'phone_requests'::regclass AND conname = 'phone_requests_assignmentId_fkey') THEN
    ALTER TABLE "phone_requests" ADD CONSTRAINT "phone_requests_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "event_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'phone_requests'::regclass AND conname = 'phone_requests_userId_fkey') THEN
    ALTER TABLE "phone_requests" ADD CONSTRAINT "phone_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;


COMMIT;
