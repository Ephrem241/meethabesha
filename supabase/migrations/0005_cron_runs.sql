-- Recurring jobs from convex/crons.ts, run by /api/cron (called every minute by pg_cron).
-- One row per job: a job runs when its interval has passed since "lastStartedAt".
-- Claiming a run is a single conditional upsert, so overlapping calls never run a job twice.
create table if not exists "cronRuns" (
  "name" text primary key,
  "lastStartedAt" double precision not null,
  "lastFinishedAt" double precision,
  "lastError" text
);
alter table "cronRuns" enable row level security;
