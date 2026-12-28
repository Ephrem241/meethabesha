import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { checkText, resolveSiteTexts, SITE_TEXT_KEYS, SITE_TEXTS, siteTextField } from "./lib/siteTexts";
import { createUser, setup } from "./testHelpers.test-utils";

async function world() {
  const t = setup();
  const admin = await createUser(t, { email: "admin@test.local", role: "admin", name: "Abeba" });
  const texts = async () => resolveSiteTexts(await t.query(api.siteTexts.published, {}), "Site");
  return { t, admin, texts };
}

describe("site texts", () => {
  test("every original text is valid as it is", () => {
    for (const key of SITE_TEXT_KEYS) expect(checkText(siteTextField(key), SITE_TEXTS[key].value)).toEqual({ value: SITE_TEXTS[key].value });
  });

  test("admins change a text, visitors see it, and a reset brings the original back", async () => {
    const { t, admin, texts } = await world();
    expect((await texts())["why.eyebrow"]).toBe("Why Site");

    await admin.as.mutation(api.siteTexts.save, { key: "hero.title", value: "  Welcome to *{site}* " });
    expect((await texts())["hero.title"]).toBe("Welcome to *Site*");
    expect(await admin.as.query(api.siteTexts.list, {})).toMatchObject([{ key: "hero.title", value: "Welcome to *{site}*", updatedBy: "Abeba" }]);

    await admin.as.mutation(api.siteTexts.reset, { key: "hero.title" });
    expect((await texts())["hero.title"]).toBe(SITE_TEXTS["hero.title"].value);
    expect(await t.query(api.siteTexts.published, {})).toEqual([]);

    const log = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(log.map((l) => [l.action, l.metadata])).toEqual([["text.updated", { text: "hero.title" }], ["text.reset", { text: "hero.title" }]]);
  });

  test("list entries can be added, edited, reordered and deleted", async () => {
    const { t, admin, texts } = await world();
    const original = SITE_TEXTS["faq.items"].value;
    const save = (value: typeof original) => admin.as.mutation(api.siteTexts.save, { key: "faq.items", value });
    const added = { title: "New?", body: "Yes." };

    await save([added, ...original]);
    expect((await texts())["faq.items"]).toEqual([added, ...original]);
    await save([original[1], { ...added, body: "No." }]);
    expect((await texts())["faq.items"]).toEqual([original[1], { title: "New?", body: "No." }]);
    await save([]);
    expect((await texts())["faq.items"]).toEqual([]);
    // Saving the original wording stores nothing.
    await save([...original]);
    expect(await t.query(api.siteTexts.published, {})).toEqual([]);
  });

  test("empty, oversized, wrongly shaped and unknown texts are refused", async () => {
    const { admin } = await world();
    const save = (key: string, value: string | { title: string; body: string }[]) => admin.as.mutation(api.siteTexts.save, { key, value });
    await expect(save("hero.title", "  ")).rejects.toThrow(/can't be empty/);
    await expect(save("hero.title", "x".repeat(161))).rejects.toThrow(/too long/);
    await expect(save("hero.title", [])).rejects.toThrow(/must be text/);
    await expect(save("faq.items", "x")).rejects.toThrow(/must be a list/);
    await expect(save("faq.items", [{ title: "Only a question", body: " " }])).rejects.toThrow(/Fill in/);
    for (const key of ["nope", "toString"]) await expect(save(key, "x")).rejects.toThrow(/doesn't exist/);
  });

  test("only admins can read the editor's list or change texts", async () => {
    const { t } = await world();
    for (const role of ["customer", "moderator"] as const) {
      const user = await createUser(t, { email: `${role}@test.local`, role });
      await expect(user.as.query(api.siteTexts.list, {})).rejects.toThrow(/permission/);
      await expect(user.as.mutation(api.siteTexts.save, { key: "hero.title", value: "x" })).rejects.toThrow(/permission/);
      await expect(user.as.mutation(api.siteTexts.reset, { key: "hero.title" })).rejects.toThrow(/permission/);
    }
    await expect(t.mutation(api.siteTexts.save, { key: "hero.title", value: "x" })).rejects.toThrow(/sign in/);
  });

  test("platform settings are still read when texts are saved in the same table", async () => {
    const { t, admin } = await world();
    const boss = await createUser(t, { email: "boss@test.local", role: "super_admin" });
    await boss.as.mutation(api.settings.update, { creditsRollover: true, supportEmail: "help@test.local", pendingPaymentTtlHours: 12, meetingResponseTtlHours: 48 });
    await admin.as.mutation(api.siteTexts.save, { key: "footer.note", value: "Hello" });
    expect((await boss.as.query(api.settings.get, {})).settings).toEqual({ creditsRollover: true, supportEmail: "help@test.local", pendingPaymentTtlHours: 12, meetingResponseTtlHours: 48 });
  });
});
