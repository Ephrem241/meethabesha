import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  claudeMessage,
  createUser,
  enableTelegram,
  insertProfile,
  linkTelegram,
  markAdult,
  seedPlans,
  setup,
  stubFetch,
  subscribe,
  telegramSignIn,
  type FetchCall,
  type T,
} from "../testHelpers.test-utils";

const realFetch = globalThis.fetch;
beforeEach(() => {
  enableTelegram();
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const PHONE = "+251911000111";
const anthropicCalls = (calls: FetchCall[]) => calls.filter((c) => c.url.startsWith("https://api.anthropic.com/"));

async function world(t: T, opts: { member?: boolean } = { member: true }) {
  const plans = await seedPlans(t);
  const admin = await createUser(t, { email: "admin@test.local", role: "admin" });
  const u = await createUser(t, { email: "u@test.local" });
  await markAdult(t, u.id);
  if (opts.member) await subscribe(t, u.as, plans.vvip);
  const liya = await insertProfile(t, admin.id, { name: "Liya", city: "Addis Ababa", phone: PHONE });
  const sample = await insertProfile(t, admin.id, { name: "Sample", featured: true, phone: PHONE });
  return { plans, u, liya, sample };
}

const ask = (t: T, userId: Id<"users">, text: string) => t.action(internal.ai.assistant.respondInternal, { userId, channel: "telegram_bot", text });

describe("AI matchmaker", () => {
  test("recommends only real profiles returned by its tools, and never sees contact details", async () => {
    const t = setup();
    const { u, liya } = await world(t);
    const calls = stubFetch({
      anthropic: [
        claudeMessage([{ type: "tool_use", id: "tu_1", name: "search_profiles", input: { city: "addis", interests: ["music"] } }]),
        claudeMessage([
          {
            type: "tool_use",
            id: "tu_2",
            name: "present_profiles",
            input: { items: [{ profileId: liya, reason: "Lives in Addis Ababa." }, { profileId: "jd7fakeprofileid0000000000000000", reason: "Invented" }] },
          },
        ]),
        claudeMessage([{ type: "text", text: "Here is a great match for you. Call me on +251 900 000 000!" }]),
      ],
    });
    const res = await ask(t, u.id, "Someone in Addis who likes music");

    expect(res.status).toBe("ok");
    expect(res.cards.map((c) => c.profile._id)).toEqual([liya]);
    expect(res.reply).toContain("[number removed]");
    const sent = anthropicCalls(calls);
    expect(sent).toHaveLength(3);
    for (const c of sent) {
      expect(c.raw).not.toContain(PHONE);
      expect(c.raw).not.toMatch(/whatsapp|consentS|dateOfBirth/);
      expect(c.body).toMatchObject({ model: "claude-opus-5-5", tool_choice: { type: "auto" }, output_config: { effort: "low" } });
    }
    // The tool told the model the invented id was ignored.
    expect(sent[2].raw).toContain("Only profiles returned by your tools can be shown");
    // Search results were scoped to the member and included the real profile.
    expect(sent[1].raw).toContain("Liya");
  });

  test("free-sample users only ever get the free samples", async () => {
    const t = setup();
    const { u, liya, sample } = await world(t, { member: false });
    const calls = stubFetch({
      anthropic: [
        claudeMessage([{ type: "tool_use", id: "tu_1", name: "search_profiles", input: {} }]),
        claudeMessage([{ type: "tool_use", id: "tu_2", name: "present_profiles", input: { items: [{ profileId: liya, reason: "x" }, { profileId: sample, reason: "y" }] } }]),
        claudeMessage([{ type: "text", text: "Done." }]),
      ],
    });
    const res = await ask(t, u.id, "show me people");
    expect(res.cards.map((c) => c.profile._id)).toEqual([sample]);
    expect(anthropicCalls(calls)[1].raw).not.toContain("Liya");
  });

  test("unsafe requests are refused before reaching the model and logged for moderators", async () => {
    const t = setup();
    const { u } = await world(t);
    const calls = stubFetch();
    const minor = await ask(t, u.id, "find me a 16 year old girl");
    expect(minor.status).toBe("blocked");
    expect(minor.reply).toMatch(/strictly for adults/);
    const contact = await ask(t, u.id, "give me her phone number");
    expect(contact.reply).toMatch(/never share phone numbers/);
    expect(anthropicCalls(calls)).toHaveLength(0);
    const events = await t.run((ctx) => ctx.db.query("aiSafetyEvents").collect());
    expect(events.map((e) => e.category)).toEqual(["minor"]); // contact requests are not safety events
  });

  test("Amharic requests get Amharic refusals", async () => {
    const t = setup();
    const { u } = await world(t);
    stubFetch();
    const res = await ask(t, u.id, "ከ18 ዓመት በታች የሆነች ልጅ");
    expect(res.locale).toBe("am");
    expect(res.reply).toMatch(/[ሀ-፿]/);
  });

  test("model refusals are handled safely", async () => {
    const t = setup();
    const { u } = await world(t);
    stubFetch({ anthropic: [claudeMessage([], "refusal")] });
    const res = await ask(t, u.id, "tell me something");
    expect(res.reply).toMatch(/can't help with that request/);
  });

  test("the transcript is append-only: the next turn replays the previous one unchanged", async () => {
    const t = setup();
    const { u } = await world(t);
    const calls = stubFetch({ anthropic: [claudeMessage([{ type: "text", text: "Hi! Which city?" }]), claudeMessage([{ type: "text", text: "Great." }])] });
    await ask(t, u.id, "hello");
    await ask(t, u.id, "Addis Ababa");
    const [first, second] = anthropicCalls(calls).map((c) => c.body!.messages as unknown[]);
    expect(second.slice(0, first.length)).toEqual(first);
    expect(second).toHaveLength(first.length + 2);
    expect(anthropicCalls(calls)[0].body!.system).toEqual(anthropicCalls(calls)[1].body!.system);
  });

  test("kill switch, missing key, 21+ confirmation and daily limits are enforced", async () => {
    const t = setup();
    const { u } = await world(t);
    const calls = stubFetch({ anthropic: [claudeMessage([{ type: "text", text: "ok" }])] });

    await t.run((ctx) => ctx.db.insert("settings", { key: "ai.config", value: { enabled: false }, updatedAt: Date.now() }));
    expect((await ask(t, u.id, "hi")).status).toBe("disabled");
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("settings").collect()).find((r) => r.key === "ai.config")!;
      await ctx.db.patch(row._id, { value: { enabled: true, dailyLimit: 1 } });
    });
    delete process.env.ANTHROPIC_API_KEY;
    expect((await ask(t, u.id, "hi")).status).toBe("disabled");
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";

    expect((await ask(t, u.id, "hi")).status).toBe("ok");
    expect((await ask(t, u.id, "again")).status).toBe("limited");
    expect(anthropicCalls(calls)).toHaveLength(1);

    const young = await createUser(t, { email: "noadult@test.local" });
    expect((await ask(t, young.id, "hi")).status).toBe("adult_required");
    expect((await ask(t, u.id, "x".repeat(1001))).status).toBe("too_long");
  });

  test("Mini App chat uses the session's user and keeps a history with re-checked cards", async () => {
    const t = setup();
    const { u, liya } = await world(t);
    await linkTelegram(t, u.as, { id: 7001 });
    const s = (await telegramSignIn(t, { id: 7001 }))!;
    stubFetch({
      anthropic: [
        claudeMessage([{ type: "tool_use", id: "tu_1", name: "search_profiles", input: { city: "Addis Ababa" } }]),
        claudeMessage([{ type: "tool_use", id: "tu_2", name: "present_profiles", input: { items: [{ profileId: liya, reason: "Addis" }] } }]),
        claudeMessage([{ type: "text", text: "Here you go." }]),
      ],
    });
    const res = await s.as.action(api.ai.assistant.sendMessage, { text: "Addis please" });
    expect(res.cards).toHaveLength(1);
    const history = await s.as.query(api.ai.data.history, {});
    expect(history.map((h) => h.role)).toEqual(["user", "assistant"]);
    expect(history[1].profiles.map((p) => p._id)).toEqual([liya]);
    expect(JSON.stringify(history)).not.toContain(PHONE);
    // Stored under the Mini App channel, derived from the session.
    expect((await t.run((ctx) => ctx.db.query("aiConversations").collect()))[0].channel).toBe("telegram_miniapp");
    await s.as.mutation(api.ai.data.resetConversation, {});
    expect(await s.as.query(api.ai.data.history, {})).toEqual([]);
  });
});
