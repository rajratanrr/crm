-- Protect all project deletion paths. Existing standalone events remain untouched.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'event_assignments'::regclass
      AND conname = 'event_assignments_eventId_fkey' AND confdeltype = 'c'
  ) THEN
    ALTER TABLE "event_assignments"
      DROP CONSTRAINT IF EXISTS "event_assignments_eventId_fkey",
      ADD CONSTRAINT "event_assignments_eventId_fkey" FOREIGN KEY ("eventId")
        REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'events'::regclass
      AND conname = 'events_projectId_fkey' AND confdeltype = 'c'
  ) THEN
    ALTER TABLE "events"
      DROP CONSTRAINT IF EXISTS "events_projectId_fkey",
      ADD CONSTRAINT "events_projectId_fkey" FOREIGN KEY ("projectId")
        REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
