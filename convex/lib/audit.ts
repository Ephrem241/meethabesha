import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** Records an administrative or system action. Never pass contact details or secrets in metadata. */
export async function logAudit(
  ctx: MutationCtx,
  entry: {
    adminId?: Id<"users">;
    action: string;
    targetType: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
  },
) {
  await ctx.db.insert("auditLogs", { ...entry, timestamp: Date.now() });
}
