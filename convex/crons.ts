import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("expire subscriptions", { minutes: 15 }, internal.subscriptions.expireDue, {});
crons.interval("cancel unpaid payments", { hours: 1 }, internal.payments.cleanupStalePending, {});
// Server face blur: reprocess photos made with an older blur (or in the browser) and retry stuck jobs.
crons.interval("reprocess outdated photos", { minutes: 15 }, internal.photos.reprocessOutdated, {});
// Telegram and AI bookkeeping: processed update ids, expired pairing tokens, old AI conversations.
crons.interval("telegram cleanup", { hours: 1 }, internal.telegram.updates.cleanup, {});
// Meeting requests: expire unanswered requests, complete past meetings, resume stalled notifications.
crons.interval("meeting sweep", { minutes: 10 }, internal.meetings.sweep, {});
// Meeting requests: delete old response links and clear free text from long-closed requests.
crons.interval("meeting retention", { hours: 24 }, internal.meetings.retention, {});
export default crons;
