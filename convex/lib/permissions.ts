import { getAuthSessionId, getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { Role } from "./validators";

/**
 * Role-based access control. Every staff operation calls `requirePermission`
 * on the server; UI checks are only a convenience.
 */
export const PERMISSIONS = {
  "dashboard.read": ["moderator", "admin", "super_admin"],
  "profiles.read": ["moderator", "admin", "super_admin"],
  "profiles.write": ["admin", "super_admin"],
  "profiles.verify": ["moderator", "admin", "super_admin"],
  "profiles.delete": ["admin", "super_admin"],
  "consent.review": ["moderator", "admin", "super_admin"],
  "contacts.read": ["admin", "super_admin"],
  "contacts.write": ["admin", "super_admin"],
  "plans.manage": ["super_admin"],
  // Discounts on membership prices (/admin/discounts). Regular prices need plans.manage.
  "discounts.manage": ["admin", "super_admin"],
  "payments.read": ["admin", "super_admin"],
  "payments.review": ["admin", "super_admin"],
  "payments.manage": ["super_admin"],
  "subscriptions.read": ["admin", "super_admin"],
  "subscriptions.manage": ["admin", "super_admin"],
  "credits.adjust": ["admin", "super_admin"],
  "unlocks.read": ["admin", "super_admin"],
  "customers.read": ["admin", "super_admin"],
  "customers.manage": ["admin", "super_admin"],
  "reports.manage": ["moderator", "admin", "super_admin"],
  "settings.manage": ["super_admin"],
  // Website texts (/admin/texts).
  "content.manage": ["admin", "super_admin"],
  "admins.manage": ["super_admin"],
  "audit.read": ["admin", "super_admin"],
  // Super VVIP profile inquiry inbox: read, reply, assign and change status.
  "inquiries.manage": ["admin", "super_admin"],
  // Customer support inbox (floating Help chat): read, reply, assign and change status.
  "support.manage": ["admin", "super_admin"],
  // Telegram bot and Mini App: analytics and linked accounts; unlinking an account.
  "telegram.read": ["admin", "super_admin"],
  "telegram.manage": ["admin", "super_admin"],
  // Bot settings (webhook, welcome text, maintenance).
  "bot.manage": ["super_admin"],
  // Meeting requests: view requests, notification status and history.
  "meetings.read": ["admin", "super_admin"],
  // Meeting requests: availability, owner notification setup, cancel, revoke and resend links.
  "meetings.manage": ["admin", "super_admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function roleOf(user: Doc<"users">): Role {
  return user.role ?? "customer";
}

export function isStaff(user: Doc<"users">) {
  return roleOf(user) !== "customer";
}

export function hasPermission(user: Doc<"users">, permission: Permission) {
  return (PERMISSIONS[permission] as readonly Role[]).includes(roleOf(user));
}

export function permissionsFor(r: Role): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) =>
    (PERMISSIONS[p] as readonly Role[]).includes(r),
  );
}

/**
 * The signed-in user id, or null. Also rejects JWTs whose session was
 * deleted (signed out, or revoked when Telegram is unlinked), so revocation
 * takes effect immediately instead of when the JWT expires.
 */
export async function authUserId(ctx: QueryCtx): Promise<Id<"users"> | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  const raw = await getAuthSessionId(ctx);
  const sessionId = raw ? ctx.db.normalizeId("authSessions", raw) : null;
  if (sessionId && !(await ctx.db.get(sessionId))) return null;
  return userId;
}

export async function getViewer(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const userId = await authUserId(ctx);
  if (!userId) return null;
  const user = await ctx.db.get(userId);
  if (!user || (user.status ?? "active") !== "active") return null;
  return user;
}

export async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const userId = await authUserId(ctx);
  if (!userId) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in to continue." });
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in to continue." });
  const status = user.status ?? "active";
  if (status === "suspended")
    throw new ConvexError({ code: "SUSPENDED", message: "Your account is suspended. Please contact support." });
  if (status === "closed")
    throw new ConvexError({ code: "UNAUTHENTICATED", message: "This account has been closed." });
  return user;
}

export async function requirePermission(ctx: QueryCtx, permission: Permission): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (!hasPermission(user, permission)) {
    throw new ConvexError({ code: "FORBIDDEN", message: "You do not have permission to perform this action." });
  }
  return user;
}

export type UserId = Id<"users">;
