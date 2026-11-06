import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("expire subscriptions", { minutes: 15 }, internal.subscriptions.expireDue, {});
crons.interval("cancel unpaid payments", { hours: 1 }, internal.payments.cleanupStalePending, {});
// Server face blur: reprocess photos made with an older blur (or in the browser) and retry stuck jobs.
crons.interval("reprocess outdated photos", { minutes: 15 }, internal.photos.reprocessOutdated, {});
export default crons;
