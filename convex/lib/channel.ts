import { getAuthSessionId } from "@convex-dev/auth/server";
import type { QueryCtx } from "../_generated/server";
import type { Channel } from "./validators";

/**
 * The platform of the current Convex Auth session, derived on the server:
 * sessions created by the Telegram sign-in provider are recorded in
 * `telegramSessions` (see convex/telegram/auth.ts). Everything else is the
 * website. The bot never uses a session; it passes "telegram_bot" itself.
 */
export async function sessionChannel(ctx: QueryCtx): Promise<Channel> {
  const sessionId = await getAuthSessionId(ctx);
  if (!sessionId) return "web";
  const row = await ctx.db
    .query("telegramSessions")
    .withIndex("by_session", (q) => q.eq("sessionId", sessionId))
    .first();
  return row ? "telegram_miniapp" : "web";
}
