import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { logAudit } from "./lib/audit";
import { buildSearchText } from "./lib/profiles";

/**
 * DEMO DATA — fictional profiles for development and QA only.
 * Every record is flagged `isDemo: true`, shows a "Demo" badge in admin, and
 * can be removed with `npx convex run seed:removeDemoData`. Never run in production.
 */
const DEMO = [
  { displayName: "Selam", dob: "1997-04-12", gender: "Woman", city: "Addis Ababa", loc: "Bole", bio: "Coffee ceremony enthusiast, architect by day, amateur painter by night. Looking for good conversation and someone who loves Sunday walks up Entoto.", interests: ["Art", "Coffee", "Hiking", "Architecture"], languages: ["Amharic", "English"], intentions: ["Long-term relationship"] },
  { displayName: "Dawit", dob: "1994-09-02", gender: "Man", city: "Addis Ababa", loc: "Kazanchis", bio: "Software engineer who cooks a mean shiro. Big fan of jazz evenings and weekend football.", interests: ["Music", "Cooking", "Football", "Technology"], languages: ["Amharic", "English", "Afaan Oromo"], intentions: ["Long-term relationship", "Friendship"] },
  { displayName: "Hanna", dob: "1999-01-25", gender: "Woman", city: "Hawassa", loc: "Lakeside", bio: "Nurse, book lover and early riser. Happiest by the lake with a good novel.", interests: ["Reading", "Travel", "Fitness"], languages: ["Amharic", "English"], intentions: ["Long-term relationship"] },
  { displayName: "Yonas", dob: "1991-06-30", gender: "Man", city: "Bahir Dar", loc: "City centre", bio: "Tour guide who knows every monastery on Lake Tana. Curious, calm, and always up for an adventure.", interests: ["Travel", "History", "Photography"], languages: ["Amharic", "English", "Tigrinya"], intentions: ["Friendship", "Casual dating"] },
  { displayName: "Meron", dob: "1996-11-08", gender: "Woman", city: "Addis Ababa", loc: "CMC", bio: "Marketing lead, gym regular and a terrible but enthusiastic dancer. Let's find the best kitfo in town.", interests: ["Fitness", "Dancing", "Food", "Fashion"], languages: ["Amharic", "English"], intentions: ["Long-term relationship"] },
  { displayName: "Abel", dob: "1993-03-17", gender: "Man", city: "Dire Dawa", loc: "Kezira", bio: "Teacher, chess player and a lover of old Ethiopian music. Looking for someone kind and witty.", interests: ["Chess", "Music", "Teaching", "Reading"], languages: ["Amharic", "English", "Somali"], intentions: ["Long-term relationship"] },
];

export const demoProfiles = internalMutation({
  args: { adminEmail: v.string() },
  handler: async (ctx, args) => {
    const admin = await ctx.db.query("users").withIndex("email", (q) => q.eq("email", args.adminEmail.toLowerCase())).unique();
    if (!admin) throw new ConvexError("Admin account not found.");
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
        featured: i <= 4,
        searchText: buildSearchText(profile),
        isDemo: true,
        createdBy: admin._id,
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
        updatedAt: now,
      });
    }
    await logAudit(ctx, { adminId: admin._id, action: "seed.demo_profiles", targetType: "profile", metadata: { count: DEMO.length } });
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
      for (const ph of p.photos) await ctx.storage.delete(ph.storageId);
      await ctx.db.delete(p._id);
    }
    return `Removed ${rows.length} demo profiles.`;
  },
});
