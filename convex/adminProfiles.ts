import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { SAMPLE_LIMIT } from "./lib/access";
import { logAudit } from "./lib/audit";
import { ageFromDob, isValidIsoDate, MIN_AGE } from "./lib/dates";
import { expiringTokenDeadline, staffImageUrl } from "./lib/imageTokens";
import { purgeProfileMeetings } from "./lib/meetings/lifecycle";
import { hasPermission, requirePermission } from "./lib/permissions";
import { BLUR_VERSION, isPublishable, markAllForReprocessing, newPhoto, queued, scheduleProcessing, type Photo } from "./lib/photos";
import { buildSearchText, categoryOf, listRankFor, placementOf } from "./lib/profiles";
import { validateUploadedImages } from "./lib/storage";
import { consentStatus, listPlacement, manualHead, membershipTier, publicationStatus, verificationStatus } from "./lib/validators";

const MAX_PHOTOS = 12;
const PHONE_RE = /^\+?[0-9 ()-]{7,20}$/;

const profileFields = {
  displayName: v.string(),
  dateOfBirth: v.string(),
  gender: v.optional(v.string()),
  city: v.string(),
  approximateLocation: v.optional(v.string()),
  bio: v.string(),
  interests: v.array(v.string()),
  languages: v.array(v.string()),
  datingIntentions: v.array(v.string()),
  // Membership category. Members with this tier or higher can see the profile.
  category: membershipTier,
  // Pin in discovery. Omitted on create means no pin; omitted on update keeps the current pin.
  placement: v.optional(listPlacement),
};

const contactFields = {
  phone: v.optional(v.string()),
  whatsapp: v.optional(v.string()),
  alternativeContact: v.optional(v.string()),
};

const consentFields = {
  consentStatus,
  consentSource: v.optional(v.string()),
  consentDate: v.optional(v.string()),
  consentNotes: v.optional(v.string()),
  photoConsent: v.boolean(),
  // Staff attest that the subject's age (21+) was checked against a document.
  // Omitted on update = unchanged.
  ageVerified: v.optional(v.boolean()),
  ageVerificationMethod: v.optional(v.string()),
};

function cleanList(list: string[], max = 20) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const item = raw.trim().slice(0, 40);
    if (item && !seen.has(item.toLowerCase())) {
      seen.add(item.toLowerCase());
      out.push(item);
    }
  }
  return out.slice(0, max);
}

function opt(s: string | undefined, max: number) {
  const t = s?.trim();
  return t ? t.slice(0, max) : undefined;
}

function validateProfile(args: {
  displayName: string;
  dateOfBirth: string;
  gender?: string;
  city: string;
  approximateLocation?: string;
  bio: string;
  interests: string[];
  languages: string[];
  datingIntentions: string[];
}) {
  const displayName = args.displayName.trim();
  if (displayName.length < 2 || displayName.length > 60) throw new ConvexError("Display name must be 2–60 characters.");
  if (!isValidIsoDate(args.dateOfBirth)) throw new ConvexError("Date of birth must be a valid date (YYYY-MM-DD).");
  const age = ageFromDob(args.dateOfBirth);
  if (age < MIN_AGE) throw new ConvexError(`Profiles must belong to adults aged ${MIN_AGE} or over.`);
  if (age > 100) throw new ConvexError("Please check the date of birth.");
  const city = args.city.trim();
  if (city.length < 2 || city.length > 60) throw new ConvexError("City is required.");
  const bio = args.bio.trim();
  if (bio.length > 1500) throw new ConvexError("Biography must be at most 1500 characters.");
  return {
    displayName,
    dateOfBirth: args.dateOfBirth,
    gender: opt(args.gender, 30),
    city,
    approximateLocation: opt(args.approximateLocation, 80),
    bio,
    interests: cleanList(args.interests),
    languages: cleanList(args.languages, 10),
    datingIntentions: cleanList(args.datingIntentions, 6),
  };
}

function validateContact(args: { phone?: string; whatsapp?: string; alternativeContact?: string }) {
  const phone = opt(args.phone, 20);
  const whatsapp = opt(args.whatsapp, 20);
  if (phone && !PHONE_RE.test(phone)) throw new ConvexError("Phone number is not valid.");
  if (whatsapp && !PHONE_RE.test(whatsapp)) throw new ConvexError("WhatsApp number is not valid.");
  return { phone, whatsapp, alternativeContact: opt(args.alternativeContact, 120) };
}

function validateConsent(args: {
  consentStatus: Doc<"privateContacts">["consentStatus"];
  consentSource?: string;
  consentDate?: string;
  consentNotes?: string;
  photoConsent: boolean;
}) {
  const consentSource = opt(args.consentSource, 200);
  const consentDate = opt(args.consentDate, 10);
  if (consentDate && !isValidIsoDate(consentDate)) throw new ConvexError("Consent date must be a valid date.");
  if (consentDate && consentDate > new Date().toISOString().slice(0, 10))
    throw new ConvexError("Consent date cannot be in the future.");
  if (args.consentStatus === "granted" && (!consentSource || !consentDate)) {
    throw new ConvexError("Granted consent must be documented with a source and a date.");
  }
  return {
    consentStatus: args.consentStatus,
    consentSource,
    consentDate,
    consentNotes: opt(args.consentNotes, 1000),
    photoConsent: args.photoConsent,
  };
}

/** Age-verification fields to store, given the staff attestation (undefined = keep existing). */
function ageVerificationPatch(
  args: { ageVerified?: boolean; ageVerificationMethod?: string },
  existing: Doc<"privateContacts"> | null,
  adminId: Id<"users">,
  now: number,
) {
  if (args.ageVerified === undefined) return {};
  if (!args.ageVerified) return { ageVerifiedAt: undefined, ageVerifiedBy: undefined, ageVerificationMethod: undefined };
  const method = opt(args.ageVerificationMethod, 80) ?? "ID document";
  if (existing?.ageVerifiedAt && existing.ageVerificationMethod === method) return {};
  return { ageVerifiedAt: now, ageVerifiedBy: adminId, ageVerificationMethod: method };
}

/** Fields that take a profile offline. A hidden profile can never stay a free sample. */
const HIDE = { publicationStatus: "hidden" as const, featured: false };

/** Signed staff URL (admins: original; any staff: blurred derivative). Null without a time bucket. */
async function staffPhotoUrl(viewerId: Id<"users">, profileId: Id<"profiles">, storageId: Id<"_storage">, bucket: number | undefined) {
  if (bucket === undefined) return null;
  return await staffImageUrl(viewerId, profileId, storageId, expiringTokenDeadline());
}

/** Customer-facing state of a photo, for the admin panel. */
function photoState(ph: Photo): "processing" | "live" | "needs_review" | "failed" {
  if (ph.status === "needs_review" || ph.status === "failed") return ph.status;
  if (isPublishable(ph)) return "live";
  return "processing";
}

async function getContact(ctx: QueryCtx, profileId: Id<"profiles">) {
  return await ctx.db
    .query("privateContacts")
    .withIndex("by_profile", (q) => q.eq("profileId", profileId))
    .unique();
}

async function loadProfile(ctx: QueryCtx, id: Id<"profiles">) {
  const p = await ctx.db.get(id);
  if (!p) throw new ConvexError("Profile not found.");
  return p;
}

/** Reasons a profile cannot be published right now (empty = publishable). */
export function publishBlockers(p: Doc<"profiles">, c: Doc<"privateContacts"> | null): string[] {
  const reasons: string[] = [];
  if (ageFromDob(p.dateOfBirth) < MIN_AGE) reasons.push(`Profile subject must be ${MIN_AGE} or older.`);
  if (!c || c.consentStatus !== "granted" || !c.consentSource || !c.consentDate)
    reasons.push("Documented consent (status granted, source and date) is required.");
  if (p.photos.length > 0 && !c?.photoConsent) reasons.push("Photo publication consent is required for profiles with photos.");
  if (!c?.ageVerifiedAt) reasons.push(`The subject's age (${MIN_AGE}+) must be verified from an ID document.`);
  if (p.verificationStatus === "rejected") reasons.push("Verification was rejected.");
  return reasons;
}

// ---------- Queries ----------

export const list = query({
  args: {
    status: v.optional(publicationStatus),
    search: v.optional(v.string()),
    // Client time bucket for signed thumbnail URLs (see lib/imageTokens.ts).
    bucket: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requirePermission(ctx, "profiles.read");
    let rows: Doc<"profiles">[];
    if (args.status) {
      rows = await ctx.db
        .query("profiles")
        .withIndex("by_publication", (q) => q.eq("publicationStatus", args.status!))
        .order("desc")
        .take(500);
    } else {
      rows = await ctx.db.query("profiles").withIndex("by_updated").order("desc").take(500);
    }
    const s = args.search?.trim().toLowerCase();
    if (s) rows = rows.filter((r) => r.searchText.includes(s));
    const canSeeConsent = hasPermission(viewer, "consent.review");
    const canSeeUnlocks = hasPermission(viewer, "unlocks.read");
    return await Promise.all(
      rows.map(async (p) => {
        const c = canSeeConsent ? await getContact(ctx, p._id) : null;
        const unlockCount = canSeeUnlocks
          ? (await ctx.db.query("contactUnlocks").withIndex("by_profile", (q) => q.eq("profileId", p._id)).collect()).length
          : null;
        // Thumbnails show the blurred derivative (originals only on the detail page, for admins).
        const thumb = p.photos.find((ph) => ph.blurredStorageId)?.blurredStorageId;
        const main = thumb ? await staffPhotoUrl(viewer._id, p._id, thumb, args.bucket) : null;
        return {
          _id: p._id,
          displayName: p.displayName,
          age: ageFromDob(p.dateOfBirth),
          city: p.city,
          publicationStatus: p.publicationStatus,
          verificationStatus: p.verificationStatus,
          featured: p.featured,
          placement: placementOf(p),
          category: categoryOf(p),
          photoCount: p.photos.length,
          // Photos customers can't see yet: still processing, or quarantined for review.
          hiddenPhotos: p.photos.filter((ph) => !isPublishable(ph)).length,
          quarantinedPhotos: p.photos.filter((ph) => ph.status === "needs_review" || ph.status === "failed").length,
          mainPhotoUrl: main,
          consentStatus: c?.consentStatus ?? null,
          ageVerified: c ? !!c.ageVerifiedAt : null,
          // Contact unlocks this profile has received (one per member), when the viewer may see unlocks.
          unlockCount,
          isDemo: p.isDemo ?? false,
          updatedAt: p.updatedAt,
        };
      }),
    );
  },
});

export const get = query({
  args: {
    id: v.id("profiles"),
    // Client time bucket for signed photo URLs (see lib/imageTokens.ts).
    bucket: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requirePermission(ctx, "profiles.read");
    const p = await ctx.db.get(args.id);
    if (!p) return null;
    const c = await getContact(ctx, p._id);
    // Originals only for admins who manage profiles; moderators see blurred copies.
    const canOriginals = hasPermission(viewer, "profiles.write");
    const photos = await Promise.all(
      p.photos.map(async (ph) => ({
        storageId: ph.storageId,
        url: canOriginals ? await staffPhotoUrl(viewer._id, p._id, ph.storageId, args.bucket) : null,
        // The server-made derivative every customer sees; null while processing or quarantined.
        blurredUrl: ph.blurredStorageId ? await staffPhotoUrl(viewer._id, p._id, ph.blurredStorageId, args.bucket) : null,
        hasBlurred: !!ph.blurredStorageId,
        state: photoState(ph),
        heads: ph.faces ?? null,
        blurMode: ph.wholeBlur ? ("whole" as const) : ph.manualHeads?.length ? ("manual" as const) : ("auto" as const),
        outdated: ph.blurVersion !== BLUR_VERSION,
        error: ph.error ?? null,
      })),
    );
    const canContacts = hasPermission(viewer, "contacts.read");
    const canConsent = hasPermission(viewer, "consent.review");
    const unlockCount = (await ctx.db.query("contactUnlocks").withIndex("by_profile", (q) => q.eq("profileId", p._id)).collect()).length;
    const openReports = (await ctx.db.query("reports").withIndex("by_profile", (q) => q.eq("profileId", p._id)).collect()).filter(
      (r) => r.status === "open" || r.status === "reviewing",
    ).length;
    return {
      profile: {
        _id: p._id,
        displayName: p.displayName,
        dateOfBirth: p.dateOfBirth,
        age: ageFromDob(p.dateOfBirth),
        gender: p.gender ?? "",
        city: p.city,
        approximateLocation: p.approximateLocation ?? "",
        bio: p.bio,
        interests: p.interests,
        languages: p.languages,
        datingIntentions: p.datingIntentions,
        verificationStatus: p.verificationStatus,
        verificationNotes: p.verificationNotes ?? "",
        verifiedAt: p.verifiedAt ?? null,
        publicationStatus: p.publicationStatus,
        publishedAt: p.publishedAt ?? null,
        featured: p.featured,
        placement: placementOf(p),
        // When the pin was set (for "top" and "bottom"), from its listRank.
        pinnedAt: placementOf(p) === "none" ? null : Math.abs(p.listRank ?? 0),
        category: categoryOf(p),
        isDemo: p.isDemo ?? false,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      },
      photos,
      contact: canContacts && c
        ? { phone: c.phone ?? "", whatsapp: c.whatsapp ?? "", alternativeContact: c.alternativeContact ?? "" }
        : null,
      consent: canConsent && c
        ? {
            consentStatus: c.consentStatus,
            consentSource: c.consentSource ?? "",
            consentDate: c.consentDate ?? "",
            consentNotes: c.consentNotes ?? "",
            photoConsent: c.photoConsent,
            ageVerified: !!c.ageVerifiedAt,
            ageVerifiedAt: c.ageVerifiedAt ?? null,
            ageVerificationMethod: c.ageVerificationMethod ?? "",
            consentReviewedAt: c.consentReviewedAt ?? null,
            hasPhone: !!c.phone,
            hasWhatsapp: !!c.whatsapp,
          }
        : null,
      publishBlockers: publishBlockers(p, c),
      stats: { unlockCount, openReports },
      permissions: {
        canEdit: hasPermission(viewer, "profiles.write"),
        canViewOriginals: canOriginals,
        canVerify: hasPermission(viewer, "profiles.verify"),
        canDelete: hasPermission(viewer, "profiles.delete"),
        canContacts,
        canEditContacts: hasPermission(viewer, "contacts.write"),
        canConsent,
      },
    };
  },
});

export const history = query({
  args: { id: v.id("profiles") },
  handler: async (ctx, args) => {
    await requirePermission(ctx, "profiles.read");
    const logs = await ctx.db
      .query("auditLogs")
      .withIndex("by_target", (q) => q.eq("targetType", "profile").eq("targetId", args.id))
      .order("desc")
      .take(100);
    return await Promise.all(
      logs.map(async (l) => {
        const admin = l.adminId ? await ctx.db.get(l.adminId) : null;
        return { _id: l._id, action: l.action, timestamp: l.timestamp, metadata: l.metadata ?? null, adminName: admin?.name ?? admin?.email ?? "System" };
      }),
    );
  },
});

// ---------- Mutations ----------

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "profiles.write");
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * An uploaded photo: the ORIGINAL only. Clients can't supply a blurred copy;
 * the customer-facing derivative is always made on the server
 * (convex/imaging/pipeline.ts), and the photo stays hidden until it exists.
 */
const photoInput = v.object({ storageId: v.id("_storage") });
type PhotoInput = { storageId: Id<"_storage"> };

async function validatePhotos(ctx: MutationCtx, photos: PhotoInput[], now: number): Promise<Photo[]> {
  const ids = photos.map((ph) => ph.storageId);
  if (new Set(ids).size !== ids.length) throw new ConvexError("The same file was added twice.");
  await validateUploadedImages(ctx, ids);
  return ids.map((id) => newPhoto(id, now));
}

async function deletePhotoFiles(ctx: MutationCtx, ph: { storageId: Id<"_storage">; blurredStorageId?: Id<"_storage"> }) {
  await ctx.storage.delete(ph.storageId);
  if (ph.blurredStorageId) await ctx.storage.delete(ph.blurredStorageId);
}

export const create = mutation({
  args: {
    ...profileFields,
    ...contactFields,
    ...consentFields,
    photos: v.array(photoInput),
  },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    if (!hasPermission(admin, "contacts.write")) throw new ConvexError("Permission denied.");
    const profile = validateProfile(args);
    const category = args.category;
    const contact = validateContact(args);
    const consent = validateConsent(args);
    if (args.photos.length > MAX_PHOTOS) throw new ConvexError(`At most ${MAX_PHOTOS} photos.`);
    const now = Date.now();
    const photos = await validatePhotos(ctx, args.photos, now);
    const placement = args.placement ?? "none";
    const id = await ctx.db.insert("profiles", {
      ...profile,
      category,
      photos,
      verificationStatus: "unverified",
      publicationStatus: "draft",
      featured: false,
      listRank: listRankFor(placement, now),
      searchText: buildSearchText(profile),
      createdBy: admin._id,
      updatedBy: admin._id,
      createdAt: now,
      updatedAt: now,
    });
    const contactId = await ctx.db.insert("privateContacts", {
      profileId: id,
      ...contact,
      ...consent,
      ...ageVerificationPatch(args, null, admin._id, now),
      consentReviewedBy: admin._id,
      consentReviewedAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      adminId: admin._id,
      action: "profile.created",
      targetType: "profile",
      targetId: id,
      metadata: { displayName: profile.displayName, category, placement, photos: args.photos.length, consentStatus: consent.consentStatus, ageVerified: !!args.ageVerified },
    });
    // Every photo is face-blurred on the server before anyone but staff can see it.
    await scheduleProcessing(ctx, id, photos);

    // Go live straight away when nothing blocks publishing (adult, documented
    // consent, photo consent). Identity verification is optional and can be
    // added later; otherwise the profile stays a draft and the reasons are returned.
    const blockers = publishBlockers((await ctx.db.get(id))!, await ctx.db.get(contactId));
    if (blockers.length === 0) {
      await ctx.db.patch(id, { publicationStatus: "published", publishedAt: now });
      await logAudit(ctx, {
        adminId: admin._id,
        action: "profile.publication_changed",
        targetType: "profile",
        targetId: id,
        metadata: { from: "draft", to: "published", via: "create" },
      });
    }
    return { id, published: blockers.length === 0, blockers };
  },
});

export const update = mutation({
  args: { id: v.id("profiles"), ...profileFields },
  handler: async (ctx, { id, ...args }) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const existing = await loadProfile(ctx, id);
    const profile = validateProfile(args);
    const changed: string[] = (Object.keys(profile) as (keyof typeof profile)[]).filter(
      (k) => JSON.stringify(profile[k] ?? null) !== JSON.stringify(existing[k] ?? null),
    );
    const previousCategory = categoryOf(existing);
    if (args.category !== previousCategory) changed.push("category");
    // Only a changed pin is re-stamped, so saving other edits never bumps a pinned profile.
    const previousPlacement = placementOf(existing);
    const placementChanged = args.placement !== undefined && args.placement !== previousPlacement;
    if (placementChanged) changed.push("placement");
    const now = Date.now();
    await ctx.db.patch(id, {
      ...profile,
      category: args.category,
      tier: undefined, // legacy field, superseded by `category`
      searchText: buildSearchText(profile),
      ...(placementChanged ? { listRank: listRankFor(args.placement!, now) } : {}),
      updatedBy: admin._id,
      updatedAt: now,
    });
    await logAudit(ctx, {
      adminId: admin._id,
      action: "profile.updated",
      targetType: "profile",
      targetId: id,
      metadata: {
        fields: changed,
        ...(args.category !== previousCategory ? { categoryFrom: previousCategory, categoryTo: args.category } : {}),
        ...(placementChanged ? { placementFrom: previousPlacement, placementTo: args.placement } : {}),
      },
    });
  },
});

export const updateContact = mutation({
  args: { id: v.id("profiles"), ...contactFields },
  handler: async (ctx, { id, ...args }) => {
    const admin = await requirePermission(ctx, "contacts.write");
    await loadProfile(ctx, id);
    const contact = validateContact(args);
    const c = await getContact(ctx, id);
    const now = Date.now();
    if (c) await ctx.db.patch(c._id, { ...contact, updatedAt: now });
    else
      await ctx.db.insert("privateContacts", {
        profileId: id,
        ...contact,
        consentStatus: "not_requested",
        photoConsent: false,
        updatedAt: now,
      });
    // Field names only — never log the numbers themselves.
    await logAudit(ctx, {
      adminId: admin._id,
      action: "profile.contact_updated",
      targetType: "profile",
      targetId: id,
      metadata: { hasPhone: !!contact.phone, hasWhatsapp: !!contact.whatsapp, hasAlternative: !!contact.alternativeContact },
    });
  },
});

export const updateConsent = mutation({
  args: { id: v.id("profiles"), ...consentFields },
  handler: async (ctx, { id, ...args }) => {
    const admin = await requirePermission(ctx, "consent.review");
    const p = await loadProfile(ctx, id);
    const consent = validateConsent(args);
    const c = await getContact(ctx, id);
    const now = Date.now();
    const age = ageVerificationPatch(args, c, admin._id, now);
    const patch = { ...consent, ...age, consentReviewedBy: admin._id, consentReviewedAt: now, updatedAt: now };
    if (c) await ctx.db.patch(c._id, patch);
    else await ctx.db.insert("privateContacts", { profileId: id, ...patch });
    // Revoked consent (or withdrawn photo consent) takes a published profile offline
    // immediately; image URLs already handed out stop working on their next request.
    const mustHide =
      p.publicationStatus === "published" &&
      (consent.consentStatus !== "granted" || (p.photos.length > 0 && !consent.photoConsent));
    if (mustHide) {
      await ctx.db.patch(id, { ...HIDE, updatedAt: now, updatedBy: admin._id });
    }
    await logAudit(ctx, {
      adminId: admin._id,
      action: consent.consentStatus === "revoked" ? "profile.consent_revoked" : "profile.consent_updated",
      targetType: "profile",
      targetId: id,
      metadata: {
        consentStatus: consent.consentStatus,
        photoConsent: consent.photoConsent,
        autoHidden: mustHide,
        ...(args.ageVerified !== undefined ? { ageVerified: args.ageVerified } : {}),
      },
    });
  },
});

export const setVerification = mutation({
  args: { id: v.id("profiles"), status: verificationStatus, notes: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.verify");
    const p = await loadProfile(ctx, args.id);
    const now = Date.now();
    await ctx.db.patch(args.id, {
      verificationStatus: args.status,
      verificationNotes: opt(args.notes, 1000),
      verifiedAt: args.status === "verified" ? now : undefined,
      verifiedBy: args.status === "verified" ? admin._id : undefined,
      // A rejected profile cannot stay public (or remain a free sample).
      ...(args.status === "rejected" && p.publicationStatus === "published" ? HIDE : {}),
      updatedAt: now,
      updatedBy: admin._id,
    });
    await logAudit(ctx, { adminId: admin._id, action: "profile.verification_changed", targetType: "profile", targetId: args.id, metadata: { from: p.verificationStatus, to: args.status } });
  },
});

export const setPublication = mutation({
  args: { id: v.id("profiles"), status: publicationStatus },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const p = await loadProfile(ctx, args.id);
    if (args.status === "published") {
      const blockers = publishBlockers(p, await getContact(ctx, p._id));
      if (blockers.length) throw new ConvexError(`Cannot publish: ${blockers.join(" ")}`);
    }
    const now = Date.now();
    // Re-publishing keeps the sample flag only while there is room under the cap.
    let featured = false;
    if (args.status === "published" && p.featured) {
      const others = (
        await ctx.db
          .query("profiles")
          .withIndex("by_publication_featured", (q) => q.eq("publicationStatus", "published").eq("featured", true))
          .take(SAMPLE_LIMIT + 1)
      ).filter((o) => o._id !== p._id);
      featured = others.length < SAMPLE_LIMIT;
    }
    await ctx.db.patch(args.id, {
      publicationStatus: args.status,
      publishedAt: args.status === "published" ? (p.publishedAt ?? now) : p.publishedAt,
      featured,
      listRank: p.listRank ?? 0, // rows from before pins existed sort after everything when unset
      updatedAt: now,
      updatedBy: admin._id,
    });
    await logAudit(ctx, { adminId: admin._id, action: "profile.publication_changed", targetType: "profile", targetId: args.id, metadata: { from: p.publicationStatus, to: args.status } });
  },
});

export const setFeatured = mutation({
  args: { id: v.id("profiles"), featured: v.boolean() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const p = await loadProfile(ctx, args.id);
    if (args.featured && p.publicationStatus !== "published") throw new ConvexError("Only published profiles can be featured.");
    if (args.featured && !p.featured) {
      const featured = await ctx.db
        .query("profiles")
        .withIndex("by_publication_featured", (q) => q.eq("publicationStatus", "published").eq("featured", true))
        .take(SAMPLE_LIMIT);
      if (featured.length >= SAMPLE_LIMIT)
        throw new ConvexError(`Only ${SAMPLE_LIMIT} profiles can be free samples. Remove one first.`);
    }
    await ctx.db.patch(args.id, { featured: args.featured, updatedAt: Date.now(), updatedBy: admin._id });
    await logAudit(ctx, { adminId: admin._id, action: "profile.featured_changed", targetType: "profile", targetId: args.id, metadata: { featured: args.featured } });
  },
});

/**
 * Pins a profile to the top or bottom of discovery, or unpins it. Pinning to
 * the top again moves the profile back above every other top pin. The pin is
 * kept through hide/republish, so a draft can be pinned before it goes live.
 */
export const setPlacement = mutation({
  args: { id: v.id("profiles"), placement: listPlacement },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const p = await loadProfile(ctx, args.id);
    const now = Date.now();
    await ctx.db.patch(args.id, { listRank: listRankFor(args.placement, now), updatedAt: now, updatedBy: admin._id });
    await logAudit(ctx, {
      adminId: admin._id,
      action: "profile.placement_changed",
      targetType: "profile",
      targetId: args.id,
      metadata: { from: placementOf(p), to: args.placement },
    });
  },
});

export const addPhotos = mutation({
  args: { id: v.id("profiles"), photos: v.array(photoInput) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const p = await loadProfile(ctx, args.id);
    if (p.photos.length + args.photos.length > MAX_PHOTOS) throw new ConvexError(`At most ${MAX_PHOTOS} photos per profile.`);
    if (args.photos.some((ph) => p.photos.some((x) => x.storageId === ph.storageId))) throw new ConvexError("That photo is already on this profile.");
    const now = Date.now();
    const added = await validatePhotos(ctx, args.photos, now);
    const c = await getContact(ctx, p._id);
    await ctx.db.patch(args.id, {
      photos: [...p.photos, ...added],
      // New photos on a published profile require photo consent to remain public.
      ...(p.publicationStatus === "published" && !c?.photoConsent ? HIDE : {}),
      updatedAt: now,
      updatedBy: admin._id,
    });
    await logAudit(ctx, { adminId: admin._id, action: "profile.photos_added", targetType: "profile", targetId: args.id, metadata: { count: args.photos.length } });
    await scheduleProcessing(ctx, args.id, added);
  },
});

/**
 * Re-runs the server face blur for one photo. This is how an admin resolves a
 * quarantined photo: auto-detect again, blur the heads they placed by hand, or
 * blur the whole photo. There is no way to publish a photo without a blur.
 */
export const requestReprocess = mutation({
  args: {
    id: v.id("profiles"),
    storageId: v.id("_storage"),
    mode: v.union(v.literal("auto"), v.literal("whole"), v.literal("manual")),
    manualHeads: v.optional(v.array(manualHead)),
  },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const p = await loadProfile(ctx, args.id);
    const photo = p.photos.find((ph) => ph.storageId === args.storageId);
    if (!photo) throw new ConvexError("Photo not found on this profile.");
    let heads: { x: number; y: number; size: number }[] | undefined;
    if (args.mode === "manual") {
      heads = (args.manualHeads ?? []).filter((h) => [h.x, h.y, h.size].every(Number.isFinite) && h.size > 0);
      if (!heads.length || heads.length > 20) throw new ConvexError("Place at least one head (at most 20).");
      if (heads.some((h) => h.x < 0 || h.x > 1 || h.y < 0 || h.y > 1 || h.size > 1)) throw new ConvexError("A placed head is outside the photo.");
    }
    const now = Date.now();
    const next = queued(photo, now, { wholeBlur: args.mode === "whole", manualHeads: heads });
    await ctx.db.patch(args.id, { photos: p.photos.map((ph) => (ph.storageId === args.storageId ? next : ph)), updatedAt: now, updatedBy: admin._id });
    await scheduleProcessing(ctx, args.id, [next]);
    await logAudit(ctx, { adminId: admin._id, action: "profile.photo_reprocess", targetType: "profile", targetId: args.id, metadata: { mode: args.mode, heads: heads?.length } });
  },
});

/** Reprocesses every photo on the server (e.g. to apply blur improvements now instead of gradually). */
export const reprocessAll = mutation({
  args: {},
  handler: async (ctx): Promise<number> => {
    const admin = await requirePermission(ctx, "profiles.write");
    const count = await markAllForReprocessing(ctx);
    await logAudit(ctx, { adminId: admin._id, action: "photo.reprocess_all", targetType: "profile", metadata: { photos: count } });
    return count;
  },
});

/** Server face-blur status across all profiles, for the admin banner. */
export const processingSummary = query({
  args: {},
  handler: async (ctx) => {
    await requirePermission(ctx, "profiles.read");
    const counts = { processing: 0, live: 0, needs_review: 0, failed: 0, outdated: 0 };
    const quarantined: { profileId: Id<"profiles">; displayName: string; storageId: Id<"_storage">; state: "needs_review" | "failed"; error: string | null }[] = [];
    for (const p of await ctx.db.query("profiles").collect()) {
      for (const ph of p.photos) {
        const state = photoState(ph);
        counts[state]++;
        if (ph.blurVersion !== BLUR_VERSION && ph.status !== "processing") counts.outdated++;
        if ((state === "needs_review" || state === "failed") && quarantined.length < 50) {
          quarantined.push({ profileId: p._id, displayName: p.displayName, storageId: ph.storageId, state, error: ph.error ?? null });
        }
      }
    }
    return { counts, quarantined };
  },
});

export const removePhoto = mutation({
  args: { id: v.id("profiles"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const p = await loadProfile(ctx, args.id);
    const photo = p.photos.find((ph) => ph.storageId === args.storageId);
    if (!photo) throw new ConvexError("Photo not found on this profile.");
    await ctx.db.patch(args.id, { photos: p.photos.filter((ph) => ph.storageId !== args.storageId), updatedAt: Date.now(), updatedBy: admin._id });
    await deletePhotoFiles(ctx, photo);
    await logAudit(ctx, { adminId: admin._id, action: "profile.photo_removed", targetType: "profile", targetId: args.id });
  },
});

/** Reorders photos; the first id becomes the main photo. */
export const reorderPhotos = mutation({
  args: { id: v.id("profiles"), storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.write");
    const p = await loadProfile(ctx, args.id);
    const current = new Set(p.photos.map((ph) => ph.storageId));
    if (args.storageIds.length !== current.size || !args.storageIds.every((id) => current.has(id))) {
      throw new ConvexError("Photo order must contain exactly the profile's photos.");
    }
    const byId = new Map(p.photos.map((ph) => [ph.storageId, ph]));
    await ctx.db.patch(args.id, { photos: args.storageIds.map((storageId) => byId.get(storageId)!), updatedAt: Date.now(), updatedBy: admin._id });
    await logAudit(ctx, { adminId: admin._id, action: "profile.photos_reordered", targetType: "profile", targetId: args.id });
  },
});

/**
 * Permanent deletion. Retention rule: a profile must be archived first.
 * Unlock and report records are retained (they reference the deleted id) for
 * accounting and moderation history; photos and contact details are erased.
 */
export const remove = mutation({
  args: { id: v.id("profiles"), confirmName: v.string() },
  handler: async (ctx, args) => {
    const admin = await requirePermission(ctx, "profiles.delete");
    const p = await loadProfile(ctx, args.id);
    if (p.publicationStatus !== "archived") throw new ConvexError("Archive the profile before deleting it.");
    if (args.confirmName.trim() !== p.displayName) throw new ConvexError("Type the display name exactly to confirm deletion.");
    for (const ph of p.photos) await deletePhotoFiles(ctx, ph);
    const c = await getContact(ctx, p._id);
    if (c) await ctx.db.delete(c._id);
    for (const table of ["favorites"] as const) {
      const rows = await ctx.db.query(table).withIndex("by_profile", (q) => q.eq("profileId", p._id)).collect();
      for (const r of rows) await ctx.db.delete(r._id);
    }
    // Meeting requests in progress are cancelled; links, availability and owner channels are erased.
    await purgeProfileMeetings(ctx, p._id, admin._id);
    await ctx.db.delete(p._id);
    await logAudit(ctx, { adminId: admin._id, action: "profile.deleted", targetType: "profile", targetId: args.id, metadata: { displayName: p.displayName } });
  },
});
