import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { requirePermission, requireUser } from "./lib/permissions";
import { enforceRateLimit } from "./lib/rateLimit";
import { reportReason, reportStatus } from "./lib/validators";

export const create = mutation({
  args: { profileId: v.id("profiles"), reason: reportReason, description: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await enforceRateLimit(ctx, `report:${user._id}`, { max: 10, windowMs: 24 * 60 * 60 * 1000 });
    const p = await ctx.db.get(args.profileId);
    if (!p) throw new ConvexError("Profile not found.");
    const dup = (await ctx.db.query("reports").withIndex("by_reporter", (q) => q.eq("reporterId", user._id)).collect()).find(
      (r) => r.profileId === args.profileId && (r.status === "open" || r.status === "reviewing"),
    );
    if (dup) throw new ConvexError("You already have an open report for this profile.");
    await ctx.db.insert("reports", {
      reporterId: user._id,
      profileId: args.profileId,
      reason: args.reason,
      description: args.description?.trim().slice(0, 1000) || undefined,
      status: "open",
      createdAt: Date.now(),
    });
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db.query("reports").withIndex("by_reporter", (q) => q.eq("reporterId", user._id)).order("desc").take(100);
    return await Promise.all(
      rows.map(async (r) => ({
        _id: r._id,
        profileName: (await ctx.db.get(r.profileId))?.displayName ?? "Removed profile",
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
      })),
    );
  },
});

export const toggleBlock = mutation({
  args: { profileId: v.id("profiles") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const existing = await ctx.db
      .query("blocks")
      .withIndex("by_user_profile", (q) => q.eq("userId", user._id).eq("profileId", args.profileId))
      .first();
    if (existing) {
      await ctx.db.delete(existing._id);
      return false;
    }
    await ctx.db.insert("blocks", { userId: user._id, profileId: args.profileId, createdAt: Date.now() });
    return true;
  },
});

/** Public: profile subjects request correction/removal/consent revocation. No account required. */
export const submitRemovalRequest = mutation({
  args: {
    requestType: v.union(v.literal("removal"), v.literal("correction"), v.literal("consent_revocation")),
    requesterName: v.string(),
    requesterContact: v.string(),
    profileReference: v.string(),
    details: v.string(),
  },
  handler: async (ctx, args) => {
    const name = args.requesterName.trim();
    const contact = args.requesterContact.trim();
    const ref = args.profileReference.trim();
    const details = args.details.trim();
    if (name.length < 2 || name.length > 80) throw new ConvexError("Please enter your name.");
    if (contact.length < 5 || contact.length > 120) throw new ConvexError("Please enter an email or phone number we can reach you on.");
    if (ref.length < 2 || ref.length > 300) throw new ConvexError("Please tell us which profile this is about.");
    if (details.length < 10 || details.length > 2000) throw new ConvexError("Please describe your request (at least 10 characters).");
    await enforceRateLimit(ctx, `removal:${contact.toLowerCase()}`, { max: 5, windowMs: 24 * 60 * 60 * 1000 });
    await enforceRateLimit(ctx, "removal:global", { max: 200, windowMs: 60 * 60 * 1000 });
    // Accept a full profile URL or a bare id.
    const idCandidate = ref.split("/").filter(Boolean).pop() ?? "";
    const profileId = ctx.db.normalizeId("profiles", idCandidate) ?? undefined;
    await ctx.db.insert("removalRequests", {
      requestType: args.requestType,
      requesterName: name,
      requesterContact: contact,
      profileReference: ref,
      profileId,
      details,
      status: "open",
      createdAt: Date.now(),
    });
  },
});

// ---------- Moderation ----------

export const adminQueue = query({
  args: { status: v.optional(reportStatus) },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "reports.manage");
    const status = args.status ?? "open";
    const reports = await ctx.db.query("reports").withIndex("by_status", (q) => q.eq("status", status)).order("desc").take(200);
    const requests = await ctx.db.query("removalRequests").withIndex("by_status", (q) => q.eq("status", status)).order("desc").take(200);
    return {
      reports: await Promise.all(
        reports.map(async (r) => {
          const [p, u] = await Promise.all([ctx.db.get(r.profileId), ctx.db.get(r.reporterId)]);
          return {
            _id: r._id,
            profileId: r.profileId,
            profileName: p?.displayName ?? "(deleted)",
            profileStatus: p?.publicationStatus ?? null,
            reporterEmail: u?.email ?? "(closed account)",
            reason: r.reason,
            description: r.description ?? "",
            status: r.status,
            resolutionNote: r.resolutionNote ?? "",
            createdAt: r.createdAt,
          };
        }),
      ),
      removalRequests: requests.map((r) => ({
        _id: r._id,
        requestType: r.requestType,
        requesterName: r.requesterName,
        requesterContact: r.requesterContact,
        profileReference: r.profileReference,
        profileId: r.profileId ?? null,
        details: r.details,
        status: r.status,
        resolutionNote: r.resolutionNote ?? "",
        createdAt: r.createdAt,
      })),
    };
  },
});

export const resolveReport = mutation({
  args: { reportId: v.id("reports"), status: reportStatus, note: v.optional(v.string()), hideProfile: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "reports.manage");
    const r = await ctx.db.get(args.reportId);
    if (!r) throw new ConvexError("Report not found.");
    const now = Date.now();
    await ctx.db.patch(r._id, {
      status: args.status,
      resolutionNote: args.note?.trim().slice(0, 1000) || undefined,
      resolvedBy: admin._id,
      resolvedAt: args.status === "resolved" || args.status === "dismissed" ? now : undefined,
    });
    if (args.hideProfile) {
      const p = await ctx.db.get(r.profileId);
      if (p && p.publicationStatus === "published") {
        await ctx.db.patch(p._id, { publicationStatus: "hidden", featured: false, updatedAt: now, updatedBy: admin._id });
        await logAudit(ctx, { adminId: admin._id, action: "profile.hidden_by_moderation", targetType: "profile", targetId: p._id, metadata: { reportId: r._id } });
      }
    }
    await logAudit(ctx, { adminId: admin._id, action: "report.updated", targetType: "report", targetId: r._id, metadata: { status: args.status, hideProfile: !!args.hideProfile } });
  },
});

export const resolveRemovalRequest = mutation({
  args: { requestId: v.id("removalRequests"), status: reportStatus, note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "reports.manage");
    const r = await ctx.db.get(args.requestId);
    if (!r) throw new ConvexError("Request not found.");
    const now = Date.now();
    await ctx.db.patch(r._id, {
      status: args.status,
      resolutionNote: args.note?.trim().slice(0, 1000) || undefined,
      resolvedBy: admin._id,
      resolvedAt: args.status === "resolved" || args.status === "dismissed" ? now : undefined,
    });
    await logAudit(ctx, { adminId: admin._id, action: "removal_request.updated", targetType: "removal_request", targetId: r._id, metadata: { status: args.status, type: r.requestType } });
  },
});
