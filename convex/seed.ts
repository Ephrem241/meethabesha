import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { newPhoto, scheduleProcessing } from "./lib/photos";
import { buildSearchText } from "./lib/profiles";
import { validateUploadedImages } from "./lib/storage";

/**
 * DEMO DATA — fictional profiles (AI-generated photos of people who don't exist).
 * Used in development and, by the owner's choice, on the live site until real
 * profiles are added. Every record is flagged `isDemo: true`, shows a "Demo"
 * badge in admin, and can be removed with `npx convex run [--prod] seed:removeDemoData`.
 */
const DEMO = [
  { displayName: "Selam", dob: "1997-04-12", gender: "Woman", city: "Addis Ababa", loc: "Bole", bio: "Coffee ceremony enthusiast, architect by day, amateur painter by night. Looking for good conversation and someone who loves Sunday walks up Entoto.", interests: ["Art", "Coffee", "Hiking", "Architecture"], languages: ["Amharic", "English"], intentions: ["Long-term relationship"] },
  { displayName: "Dawit", dob: "1994-09-02", gender: "Man", city: "Addis Ababa", loc: "Kazanchis", bio: "Software engineer who cooks a mean shiro. Big fan of jazz evenings and weekend football.", interests: ["Music", "Cooking", "Football", "Technology"], languages: ["Amharic", "English", "Afaan Oromo"], intentions: ["Long-term relationship", "Friendship"] },
  { displayName: "Hanna", dob: "1999-01-25", gender: "Woman", city: "Hawassa", loc: "Lakeside", bio: "Nurse, book lover and early riser. Happiest by the lake with a good novel.", interests: ["Reading", "Travel", "Fitness"], languages: ["Amharic", "English"], intentions: ["Long-term relationship"] },
  { displayName: "Yonas", dob: "1991-06-30", gender: "Man", city: "Bahir Dar", loc: "City centre", bio: "Tour guide who knows every monastery on Lake Tana. Curious, calm, and always up for an adventure.", interests: ["Travel", "History", "Photography"], languages: ["Amharic", "English", "Tigrinya"], intentions: ["Friendship", "Casual dating"] },
  { displayName: "Meron", dob: "1996-11-08", gender: "Woman", city: "Addis Ababa", loc: "CMC", bio: "Marketing lead, gym regular and a terrible but enthusiastic dancer. Let's find the best kitfo in town.", interests: ["Fitness", "Dancing", "Food", "Fashion"], languages: ["Amharic", "English"], intentions: ["Long-term relationship"] },
  { displayName: "Abel", dob: "1993-03-17", gender: "Man", city: "Dire Dawa", loc: "Kezira", bio: "Teacher, chess player and a lover of old Ethiopian music. Looking for someone kind and witty.", interests: ["Chess", "Music", "Teaching", "Reading"], languages: ["Amharic", "English", "Somali"], intentions: ["Long-term relationship"] },
];

const DEMO_CATEGORIES = ["VIP", "VVIP", "SUPER_VVIP"] as const;

/**
 * Inserts the demo profiles (published, with fictional contacts). Safe to re-run:
 * does nothing if demo profiles already exist. `adminEmail` is optional and only
 * records who created them, so this works on a fresh deployment with no users.
 */
export const demoProfiles = internalMutation({
  args: { adminEmail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = args.adminEmail
      ? await ctx.db.query("users").withIndex("email", (q) => q.eq("email", args.adminEmail!.toLowerCase())).unique()
      : null;
    if (args.adminEmail && !admin) throw new ConvexError("Admin account not found.");
    const existing = (await ctx.db.query("profiles").collect()).filter((p) => p.isDemo).length;
    if (existing > 0) return `Demo profiles already exist (${existing}); nothing inserted.`;
    const now = Date.now();
    let i = 0;
    for (const d of DEMO) {
      i++;
      const profile = { displayName: d.displayName, city: d.city, approximateLocation: d.loc, bio: d.bio, interests: d.interests, languages: d.languages };
      const id = await ctx.db.insert("profiles", {
        ...profile,
        dateOfBirth: d.dob,
        gender: d.gender,
        datingIntentions: d.intentions,
        photos: [],
        verificationStatus: i % 3 === 0 ? "pending" : "verified",
        publicationStatus: "published",
        publishedAt: now - i * 3600_000,
        featured: i <= 4, // the 4 free sample profiles
        listRank: 0,
        category: DEMO_CATEGORIES[(i - 1) % DEMO_CATEGORIES.length],
        searchText: buildSearchText(profile),
        isDemo: true,
        createdBy: admin?._id,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("privateContacts", {
        profileId: id,
        phone: `+251 900 000 0${i.toString().padStart(2, "0")}`,
        whatsapp: `+251 900 000 0${i.toString().padStart(2, "0")}`,
        consentStatus: "granted",
        consentSource: "DEMO DATA — fictional person",
        consentDate: new Date(now).toISOString().slice(0, 10),
        photoConsent: true,
        ageVerifiedAt: now,
        ageVerificationMethod: "DEMO DATA — fictional person",
        updatedAt: now,
      });
    }
    await logAudit(ctx, { adminId: admin?._id, action: "seed.demo_profiles", targetType: "profile", metadata: { count: DEMO.length } });
    return `Inserted ${DEMO.length} demo profiles.`;
  },
});

export const removeDemoData = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = (await ctx.db.query("profiles").collect()).filter((p) => p.isDemo);
    for (const p of rows) {
      const c = await ctx.db.query("privateContacts").withIndex("by_profile", (q) => q.eq("profileId", p._id)).unique();
      if (c) await ctx.db.delete(c._id);
      for (const ph of p.photos) {
        await ctx.storage.delete(ph.storageId);
        if (ph.blurredStorageId) await ctx.storage.delete(ph.blurredStorageId);
      }
      // Same retention rule as an admin delete: favorites go, unlock and report history stays.
      const favs = await ctx.db.query("favorites").withIndex("by_profile", (q) => q.eq("profileId", p._id)).collect();
      for (const f of favs) await ctx.db.delete(f._id);
      await ctx.db.delete(p._id);
    }
    if (rows.length) {
      await logAudit(ctx, { action: "seed.demo_removed", targetType: "profile", metadata: { count: rows.length, names: rows.map((p) => p.displayName) } });
    }
    return `Removed ${rows.length} demo profiles.`;
  },
});

/** Upload URL for `scripts/seed-demo-photos.mjs` (run through `npx convex run`). */
export const generateUploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => await ctx.storage.generateUploadUrl(),
});

/**
 * Replaces the photos of a DEMO profile with already-uploaded ORIGINALS and
 * queues them for the server face blur, exactly like an admin upload: they
 * stay hidden until their blurred derivative exists. Refuses non-demo profiles.
 */
export const attachDemoPhotos = internalMutation({
  args: {
    displayName: v.string(),
    photos: v.array(v.object({ storageId: v.id("_storage") })),
  },
  handler: async (ctx, args) => {
    const matches = (await ctx.db.query("profiles").collect()).filter((p) => p.isDemo && p.displayName === args.displayName);
    if (matches.length !== 1) throw new ConvexError(`Expected exactly one demo profile named ${args.displayName}, found ${matches.length}.`);
    const p = matches[0];
    await validateUploadedImages(ctx, args.photos.map((ph) => ph.storageId));
    for (const ph of p.photos) {
      await ctx.storage.delete(ph.storageId);
      if (ph.blurredStorageId) await ctx.storage.delete(ph.blurredStorageId);
    }
    const now = Date.now();
    const photos = args.photos.map((ph) => newPhoto(ph.storageId, now));
    await ctx.db.patch(p._id, { photos, updatedAt: now });
    await scheduleProcessing(ctx, p._id, photos);
    await logAudit(ctx, { action: "seed.demo_photos", targetType: "profile", targetId: p._id, metadata: { count: args.photos.length } });
    return `${args.displayName}: ${args.photos.length} photo(s) attached; face blurring is running on the server.`;
  },
});
