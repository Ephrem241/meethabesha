import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import { createUser, enableTelegram, errorCode, linkTelegram, markAdult, setup, stubFetch, telegramCalls, type T } from "../testHelpers.test-utils";

const realFetch = globalThis.fetch;
let calls: ReturnType<typeof stubFetch>;
beforeEach(() => {
  enableTelegram();
  calls = stubFetch();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const botSettings = { maintenance: false, sendPhotos: true, miniAppEnabled: true, welcomeEn: "Hi", welcomeAm: "ሰላም" };
const aiSettings = { enabled: true, model: "claude-opus-5-5", effort: "low", dailyLimit: 25, guidance: "Be extra warm." };

async function staff(t: T) {
  return {
    customer: (await createUser(t, { email: "c@test.local" })).as,
    moderator: (await createUser(t, { email: "m@test.local", role: "moderator" })).as,
    admin: (await createUser(t, { email: "a@test.local", role: "admin" })).as,
    superAdmin: (await createUser(t, { email: "s@test.local", role: "super_admin" })).as,
  };
}

describe("Telegram and AI admin permissions", () => {
  test("customers can't reach any Telegram or AI admin function", async () => {
    const t = setup();
    const { customer } = await staff(t);
    expect(await errorCode(customer.query(api.telegram.admin.stats, {}))).toBe("FORBIDDEN");
    expect(await errorCode(customer.query(api.telegram.admin.accounts, {}))).toBe("FORBIDDEN");
    expect(await errorCode(customer.query(api.telegram.admin.safetyEvents, {}))).toBe("FORBIDDEN");
    expect(await errorCode(customer.mutation(api.telegram.admin.updateBotSettings, botSettings))).toBe("FORBIDDEN");
    expect(await errorCode(customer.mutation(api.telegram.admin.updateAiConfig, aiSettings))).toBe("FORBIDDEN");
    expect(await errorCode(customer.action(api.telegram.admin.setup, {}))).toBe("FORBIDDEN");
    expect(await errorCode(t.query(api.telegram.admin.stats, {}))).toBe("UNAUTHENTICATED");
  });

  test("moderators review AI safety events but can't see accounts or change settings", async () => {
    const t = setup();
    const { moderator } = await staff(t);
    expect(await errorCode(moderator.query(api.telegram.admin.safetyEvents, {}))).toBeNull();
    expect(await errorCode(moderator.query(api.telegram.admin.stats, {}))).toBe("FORBIDDEN");
    expect(await errorCode(moderator.query(api.telegram.admin.accounts, {}))).toBe("FORBIDDEN");
    expect(await errorCode(moderator.mutation(api.telegram.admin.updateAiConfig, aiSettings))).toBe("FORBIDDEN");
  });

  test("admins see analytics and linked accounts and can unlink, but only super admins change bot and AI settings", async () => {
    const t = setup();
    const { admin, superAdmin } = await staff(t);
    const u = await createUser(t, { email: "u@test.local" });
    await markAdult(t, u.id);
    await linkTelegram(t, u.as, { id: 7001, username: "abebe" });

    const stats = await admin.query(api.telegram.admin.stats, {});
    expect(stats.linkedAccounts).toBe(1);
    const accounts = await admin.query(api.telegram.admin.accounts, { search: "abebe" });
    expect(accounts.map((a) => a.email)).toEqual(["u@test.local"]);
    expect(await errorCode(admin.mutation(api.telegram.admin.updateBotSettings, botSettings))).toBe("FORBIDDEN");
    expect(await errorCode(admin.mutation(api.telegram.admin.updateAiConfig, aiSettings))).toBe("FORBIDDEN");

    expect(await errorCode(admin.mutation(api.telegram.admin.unlinkAccount, { userId: u.id, reason: "" }))).not.toBeNull();
    await admin.mutation(api.telegram.admin.unlinkAccount, { userId: u.id, reason: "Reported impersonation" });
    expect(await t.run((ctx) => ctx.db.query("telegramAccounts").collect())).toHaveLength(0);

    await superAdmin.mutation(api.telegram.admin.updateBotSettings, botSettings);
    await superAdmin.mutation(api.telegram.admin.updateAiConfig, aiSettings);
    expect(await superAdmin.query(api.telegram.admin.aiConfig, {})).toMatchObject({ model: "claude-opus-5-5", dailyLimit: 25, guidance: "Be extra warm." });
    expect(await errorCode(superAdmin.mutation(api.telegram.admin.updateAiConfig, { ...aiSettings, model: "gpt-x" }))).not.toBeNull();
    expect(await errorCode(superAdmin.mutation(api.telegram.admin.updateAiConfig, { ...aiSettings, dailyLimit: 0 }))).not.toBeNull();
    const audit = (await t.run((ctx) => ctx.db.query("auditLogs").collect())).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["telegram.unlinked", "telegram.settings_updated", "ai.config_updated"]));
  });

  test("webhook setup registers the secret token, commands in both languages and the Mini App button", async () => {
    const t = setup();
    const { superAdmin } = await staff(t);
    process.env.CONVEX_SITE_URL = "https://test-deployment.convex.site";
    process.env.SITE_URL = "https://meethabesha.test";
    const res = await superAdmin.action(api.telegram.admin.setup, {});
    expect(res.ok).toBe(true);
    expect(telegramCalls(calls, "setWebhook")[0].body).toMatchObject({ url: "https://test-deployment.convex.site/telegram/webhook", secret_token: process.env.TELEGRAM_WEBHOOK_SECRET });
    expect(telegramCalls(calls, "setMyCommands").map((c) => c.body?.language_code ?? "default")).toEqual(["default", "am"]);
    expect(telegramCalls(calls, "setChatMenuButton")[0].body).toMatchObject({ menu_button: { type: "web_app", web_app: { url: "https://meethabesha.test/tg" } } });
  });
});
