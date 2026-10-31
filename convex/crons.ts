import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("expire subscriptions", { minutes: 15 }, internal.subscriptions.expireDue, {});
crons.interval("clean up abandoned checkouts", { hours: 1 }, internal.payments.cleanupStalePending, {});
export default crons;
