import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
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

async function staff(t: T) {
  return {
    customer: (await createUser(t, { email: "c@test.local" })).as,
    moderator: (await createUser(t, { email: "m@test.local", role: "moderator" })).as,
    admin: (await createUser(t, { email: "a@test.local", role: "admin" })).as,
    superAdmin: (await createUser(t, { email: "s@test.local", role: "super_admin" })).as,
  };
}

describe("Telegram admin permissions", () => {
  test("customers can't reach any Telegram admin function", async () => {
    const t = setup();
    const { customer } = await staff(t);
    expect(await errorCode(customer.query(api.telegram.admin.stats, {}))).toBe("FORBIDDEN");
    expect(await errorCode(customer.query(api.telegram.admin.accounts, {}))).toBe("FORBIDDEN");
    expect(await errorCode(customer.mutation(api.telegram.admin.updateBotSettings, botSettings))).toBe("FORBIDDEN");
    expect(await errorCode(customer.action(api.telegram.admin.setup, {}))).toBe("FORBIDDEN");
    expect(await errorCode(t.query(api.telegram.admin.stats, {}))).toBe("UNAUTHENTICATED");
  });

  test("moderators can't see Telegram analytics or accounts", async () => {
    const t = setup();
    const { moderator } = await staff(t);
    expect(await errorCode(moderator.query(api.telegram.admin.stats, {}))).toBe("FORBIDDEN");
    expect(await errorCode(moderator.query(api.telegram.admin.accounts, {}))).toBe("FORBIDDEN");
  });

  test("admins see analytics and linked accounts and can unlink, but only super admins change bot settings", async () => {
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

    expect(await errorCode(admin.mutation(api.telegram.admin.unlinkAccount, { userId: u.id, reason: "" }))).not.toBeNull();
    await admin.mutation(api.telegram.admin.unlinkAccount, { userId: u.id, reason: "Reported impersonation" });
    expect(await t.run((ctx) => ctx.db.query("telegramAccounts").collect())).toHaveLength(0);

    await superAdmin.mutation(api.telegram.admin.updateBotSettings, botSettings);
    const audit = (await t.run((ctx) => ctx.db.query("auditLogs").collect())).map((a) => a.action);
    expect(audit).toEqual(expect.arrayContaining(["telegram.unlinked", "telegram.settings_updated"]));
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
    const commands = (telegramCalls(calls, "setMyCommands")[0].body?.commands as { command: string }[]).map((c) => c.command);
    expect(commands.slice(0, 4)).toEqual(["start", "plans", "samples", "how"]);
  });

  test("webhookInfo says whether Telegram sends updates to this deployment", async () => {
    const t = setup();
    const { superAdmin } = await staff(t);
    const expectedUrl = "https://test-deployment.convex.site/telegram/webhook";
    const withWebhook = (url: string) => stubFetch({ telegram: (m) => (m === "getWebhookInfo" ? { url, pending_update_count: 2 } : true) });
    calls = withWebhook("");
    expect(await superAdmin.action(api.telegram.admin.webhookInfo, {})).toMatchObject({ configured: false, matches: false, expectedUrl });
    calls = withWebhook(expectedUrl);
    expect(await superAdmin.action(api.telegram.admin.webhookInfo, {})).toMatchObject({ configured: true, matches: true, pending: 2 });
    calls = withWebhook("https://old-deployment.convex.site/telegram/webhook");
    expect(await superAdmin.action(api.telegram.admin.webhookInfo, {})).toMatchObject({ configured: true, matches: false });
  });

  test("bot status names the bot the token belongs to, and flags a different TELEGRAM_BOT_USERNAME", async () => {
    const t = setup();
    const withBot = (username: string) => stubFetch({ telegram: (m) => (m === "getMe" ? { id: 1, is_bot: true, username } : m === "getWebhookInfo" ? { url: "", pending_update_count: 0 } : true) });
    calls = withBot("meethabesha_test_bot");
    expect(await t.action(internal.telegram.admin.cliBotStatus, {})).toMatchObject({ tokenBot: "meethabesha_test_bot", configuredBot: "meethabesha_test_bot", botMatches: true });
    calls = withBot("some_other_bot");
    const status = await t.action(internal.telegram.admin.cliBotStatus, {});
    expect(status).toMatchObject({ tokenBot: "some_other_bot", botMatches: false });
    expect(JSON.stringify(status)).not.toContain(process.env.TELEGRAM_BOT_TOKEN!);
  });
});

describe("command-line bot and AI settings (no dashboard screens)", () => {
  test("cliSetBotSettings changes only the given fields and is audit-logged", async () => {
    const t = setup();
    const result = await t.mutation(internal.telegram.admin.cliSetBotSettings, { maintenance: true, welcomeEn: "  Hello  " });
    expect(result).toMatchObject({ maintenance: true, welcomeEn: "Hello", sendPhotos: true, miniAppEnabled: true });
    const again = await t.mutation(internal.telegram.admin.cliSetBotSettings, { sendPhotos: false });
    expect(again).toMatchObject({ maintenance: true, sendPhotos: false, welcomeEn: "Hello" });
    const logs = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(logs.filter((l) => l.action === "telegram.settings_updated").every((l) => !l.adminId && (l.metadata as { via: string }).via === "cli")).toBe(true);
  });

  test("cliRegisterWebhook registers the webhook without a signed-in admin", async () => {
    const t = setup();
    const r = await t.action(internal.telegram.admin.cliRegisterWebhook, {});
    expect(r.ok).toBe(true);
    expect(telegramCalls(calls, "setWebhook")).toHaveLength(1);
  });

  test("the public settings functions still require super admin", async () => {
    const t = setup();
    const { admin } = await staff(t);
    expect(await errorCode(admin.mutation(api.telegram.admin.updateBotSettings, botSettings))).toBe("FORBIDDEN");
  });
});
