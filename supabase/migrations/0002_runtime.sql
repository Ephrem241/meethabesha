-- Tables for the app runtime (lib/server/runtime): sessions, scheduled jobs.

-- Login sessions use Convex Auth's table, which the app code already reads
-- (revocation, Telegram sessions). The cookie-less bearer token is stored as a SHA-256 hash.
drop table if exists "sessions";
create table "authSessions" (
  "_id" text primary key,
  "_creationTime" double precision not null default (extract(epoch from clock_timestamp()) * 1000),
  "userId" text not null,
  "expirationTime" double precision not null,
  "tokenHash" text unique
);
create index "authSessions_userId" on "authSessions" ("userId", "_creationTime");
alter table "authSessions" enable row level security;

-- Never written any more; kept so code that clears refresh tokens still runs.
create table "authRefreshTokens" (
  "_id" text primary key,
  "_creationTime" double precision not null default (extract(epoch from clock_timestamp()) * 1000),
  "sessionId" text not null,
  "expirationTime" double precision not null,
  "firstUsedTime" double precision,
  "parentRefreshTokenId" text
);
create index "authRefreshTokens_sessionId" on "authRefreshTokens" ("sessionId", "_creationTime");
create index "authRefreshTokens_sessionIdAndParentRefreshTokenId" on "authRefreshTokens" ("sessionId", "parentRefreshTokenId", "_creationTime");
alter table "authRefreshTokens" enable row level security;

-- ctx.scheduler.runAfter / runAt.
create table "scheduledJobs" (
  "_id" text primary key,
  "_creationTime" double precision not null default (extract(epoch from clock_timestamp()) * 1000),
  "name" text not null,
  "args" jsonb not null,
  "runAt" double precision not null,
  "state" text not null,
  "attempts" integer not null default 0,
  "startedAt" double precision,
  "completedAt" double precision,
  "error" text
);
create index "scheduledJobs_due" on "scheduledJobs" ("state", "runAt");
alter table "scheduledJobs" enable row level security;
