import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  BetaToolResultBlockParam,
  BetaToolUseBlock,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { ConvexError, v } from "convex/values";
import { z } from "zod";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { action, internalAction, type ActionCtx } from "../_generated/server";
import { aiKeyConfigured, type AiConfig } from "../lib/botConfig";
import { t, type Locale } from "../lib/i18n";
import type { PublicProfile } from "../lib/profiles";
import { channel as channelValidator, type Channel } from "../lib/validators";
import { detectLocale, isLoggedCategory, moderate, redactPrivate, safetyExcerpt, type ModerationCategory } from "./moderation";
import { systemPrompt } from "./prompt";

/**
 * The AI matchmaker (Claude, via the Messages API).
 *
 * Pipeline per message: config + kill switch -> quota -> length cap ->
 * rule-based moderation -> tool loop with restricted server-side tools ->
 * output redaction -> profile cards re-checked against live access.
 *
 * The transcript is stored append-only and replayed unchanged (thinking and
 * tool blocks included), as the API requires; the system prompt is frozen
 * per conversation. Conversations rotate instead of being edited.
 */

export const MAX_INPUT_CHARS = 1000;
const MAX_MODEL_CALLS = 5;
const ROTATE_AFTER_MESSAGES = 30;
const ROTATE_AFTER_BYTES = 200_000;

const site = () => process.env.SITE_NAME ?? "Meethabesha";

const listOf = (desc: string) => ({ type: "array" as const, items: { type: "string" as const }, description: desc });

const CRITERIA_PROPERTIES = {
  city: { type: "string", description: "City or area the member wants, e.g. Addis Ababa." },
  minAge: { type: "integer", description: "Minimum age (21 or more)." },
  maxAge: { type: "integer", description: "Maximum age." },
  gender: { type: "string", description: "Gender of people to show, if the member said." },
  interests: listOf("Interests or hobbies, e.g. music, travel, coffee."),
  intentions: listOf("What kind of relationship, e.g. friendship, serious relationship, marriage."),
  languages: listOf("Languages, e.g. Amharic, Tigrinya, English."),
};

const TOOLS: BetaTool[] = [
  {
    name: "search_profiles",
    description:
      "Search the published, verified profiles this member is allowed to see, ranked by fit. Returns at most 5 profiles with public fields only (never contact details). Call again with different criteria if results are poor.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        ...CRITERIA_PROPERTIES,
        query: { type: "string", description: "Free-text keywords (name, interest or area)." },
        limit: { type: "integer", description: "How many results, 1-5." },
      },
      required: [],
    },
  },
  {
    name: "get_profile",
    description: "Get the public details of one profile by id (from earlier tool results), and whether the member already unlocked its contact.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: { profileId: { type: "string", description: "A profileId from a previous tool result." } },
      required: ["profileId"],
    },
  },
  {
    name: "get_my_membership",
    description: "The member's current membership: plan, profile categories it opens, contact unlocks left, expiry date.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    name: "save_preferences",
    description: "Save what the member says they are looking for, so their profile results are ordered for them. Only include fields they stated.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, properties: CRITERIA_PROPERTIES, required: [] },
  },
  {
    name: "present_profiles",
    description:
      "Show profile cards to the member. Use only profileIds returned by search_profiles or get_profile in this conversation, each with one short factual reason based on the profile's listed fields. At most 5.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              profileId: { type: "string" },
              reason: { type: "string", description: "One short sentence, e.g. 'Lives in Addis Ababa and also loves jazz.'" },
            },
            required: ["profileId", "reason"],
          },
        },
      },
      required: ["items"],
    },
  },
];

// Inputs are validated again here before anything runs (defense in depth).
const str = (max: number) => z.string().max(max);
const criteriaSchema = z
  .object({
    city: str(80).optional(),
    minAge: z.number().int().min(18).max(99).optional(),
    maxAge: z.number().int().min(18).max(120).optional(),
    gender: str(30).optional(),
    interests: z.array(str(40)).max(12).optional(),
    intentions: z.array(str(40)).max(6).optional(),
    languages: z.array(str(40)).max(6).optional(),
  })
  .strict();
const TOOL_INPUT = {
  search_profiles: criteriaSchema.extend({ query: str(100).optional(), limit: z.number().int().min(1).max(5).optional() }).strict(),
  get_profile: z.object({ profileId: str(64) }).strict(),
  get_my_membership: z.object({}).strict(),
  save_preferences: criteriaSchema,
  present_profiles: z.object({ items: z.array(z.object({ profileId: str(64), reason: str(300) }).strict()).max(10) }).strict(),
} as const;

export type AssistantReply = {
  reply: string;
  cards: { profile: PublicProfile; reason: string }[];
  locale: Locale;
  status: "ok" | "blocked" | "disabled" | "limited" | "error" | "adult_required" | "too_long";
};

type TurnState = {
  userId: Id<"users">;
  seen: Set<string>;
  presented: { profileId: string; reason: string }[];
};

async function runTool(ctx: ActionCtx, st: TurnState, block: BetaToolUseBlock): Promise<BetaToolResultBlockParam> {
  const err = (message: string): BetaToolResultBlockParam => ({ type: "tool_result", tool_use_id: block.id, is_error: true, content: message });
  const name = block.name as keyof typeof TOOL_INPUT;
  const schema = TOOL_INPUT[name];
  if (!schema) return err(`Unknown tool ${block.name}.`);
  const parsed = schema.safeParse(block.input ?? {});
  if (!parsed.success) return err("INVALID_INPUT: the arguments did not match the tool schema.");
  const ok = (value: unknown): BetaToolResultBlockParam => ({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(value) });

  switch (name) {
    case "search_profiles": {
      const res = await ctx.runQuery(internal.ai.data.searchProfiles, { userId: st.userId, criteria: parsed.data as z.infer<typeof TOOL_INPUT.search_profiles> });
      for (const r of res.results) st.seen.add(r.profileId);
      return ok(res);
    }
    case "get_profile": {
      const { profileId } = parsed.data as z.infer<typeof TOOL_INPUT.get_profile>;
      const res = await ctx.runQuery(internal.ai.data.getProfileForAi, { userId: st.userId, profileId });
      if (!res) return ok({ found: false, note: "Not available to this member." });
      st.seen.add(res.profileId);
      return ok(res);
    }
    case "get_my_membership":
      return ok(await ctx.runQuery(internal.ai.data.membershipForAi, { userId: st.userId }));
    case "save_preferences":
      return ok(await ctx.runMutation(internal.ai.data.savePreferencesForAi, { userId: st.userId, criteria: parsed.data as z.infer<typeof criteriaSchema> }));
    case "present_profiles": {
      const { items } = parsed.data as z.infer<typeof TOOL_INPUT.present_profiles>;
      // Only ids a tool returned in this conversation; anything else is dropped (no invented profiles).
      const accepted = items.filter((i) => st.seen.has(i.profileId)).slice(0, 5);
      for (const i of accepted) if (!st.presented.some((p) => p.profileId === i.profileId)) st.presented.push(i);
      const dropped = items.length - accepted.length;
      return ok({ shown: accepted.length, ...(dropped ? { ignored: dropped, note: "Only profiles returned by your tools can be shown." } : {}) });
    }
  }
}

function textOf(content: BetaContentBlock[]) {
  return content
    .filter((b): b is Extract<BetaContentBlock, { type: "text" }> => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

function supportsServerFallback(model: string) {
  return model !== "claude-haiku-5-5";
}

async function callModel(client: Anthropic, config: AiConfig, model: string, system: string, messages: BetaMessageParam[]): Promise<BetaMessage> {
  return await client.beta.messages.create({
    model,
    max_tokens: 16000,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    tools: TOOLS,
    tool_choice: { type: "auto" },
    output_config: { effort: config.effort },
    messages,
    ...(supportsServerFallback(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  });
}

/** Shared by the Mini App (public action) and the bot (internal action). */
export async function respond(ctx: ActionCtx, userId: Id<"users">, ch: Channel, rawText: string): Promise<AssistantReply> {
  const text = rawText.trim();
  const locale = detectLocale(text);
  const reply = (status: AssistantReply["status"], message: string): AssistantReply => ({ reply: message, cards: [], locale, status });

  const pre = await ctx.runQuery(internal.ai.data.preflight, { userId, channel: ch });
  if (!pre.active) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in to continue." });
  if (!pre.adult) return reply("adult_required", t(locale, "ai.adultRequired"));
  if (!pre.config.enabled || !aiKeyConfigured()) return reply("disabled", t(locale, "ai.disabled"));
  if (!text) return reply("too_long", t(locale, "ai.intro", { site: site() }));
  if (text.length > MAX_INPUT_CHARS) return reply("too_long", t(locale, "ai.tooLong", { max: MAX_INPUT_CHARS }));

  const quota = await ctx.runMutation(internal.ai.data.consumeQuota, { userId, dailyLimit: pre.config.dailyLimit });
  if (!quota.ok) return reply("limited", quota.reason === "day" ? t(locale, "ai.limit") : t(locale, "error.rateLimited"));

  const convo = pre.conversation;
  const rotate =
    !convo ||
    convo.messageCount >= ROTATE_AFTER_MESSAGES ||
    convo.approxBytes >= ROTATE_AFTER_BYTES ||
    convo.model !== pre.config.model;
  const model = rotate ? pre.config.model : convo.model;
  const guidance = rotate ? pre.config.guidance : convo.guidance;
  const now = Date.now();

  const flagged = moderate(text);
  if (flagged) {
    const category: ModerationCategory = flagged.category;
    if (isLoggedCategory(category)) {
      await ctx.runMutation(internal.ai.data.recordSafetyEvent, { userId, channel: ch, category, excerpt: safetyExcerpt(text) });
    }
    const message = t(locale, `ai.blocked.${category}` as const, { site: site() });
    // The exchange is shown in the chat, but nothing is sent to the model or added to its transcript.
    await ctx.runMutation(internal.ai.data.saveTurn, {
      userId,
      channel: ch,
      conversationId: rotate ? null : convo._id,
      messages: rotate ? "[]" : convo.messages,
      messageCount: rotate ? 0 : convo.messageCount,
      seenProfileIds: rotate ? [] : convo.seenProfileIds,
      display: [
        { role: "user", text: safetyExcerpt(text), at: now },
        { role: "assistant", text: message, at: now },
      ],
      model,
      guidance,
    });
    return { reply: message, cards: [], locale, status: "blocked" };
  }

  const messages: BetaMessageParam[] = rotate ? [] : (JSON.parse(convo.messages) as BetaMessageParam[]);
  messages.push({ role: "user", content: text });
  const st: TurnState = { userId, seen: new Set(rotate ? [] : convo.seenProfileIds), presented: [] };
  const system = systemPrompt(site(), guidance);
  const client = new Anthropic();

  let finalText = "";
  let refused = false;
  try {
    for (let call = 0; call < MAX_MODEL_CALLS; call++) {
      const res = await callModel(client, pre.config, model, system, messages);
      messages.push({ role: "assistant", content: res.content });
      const turnText = textOf(res.content);
      if (turnText) finalText = turnText;
      if (res.stop_reason === "refusal") {
        refused = true;
        break;
      }
      if (res.stop_reason === "pause_turn") continue;
      const toolUses = res.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || toolUses.length === 0) break;
      // Every tool_use gets a result, all in one user message (keeps the transcript valid).
      const results: BetaToolResultBlockParam[] = [];
      for (const block of toolUses) {
        results.push(
          call === MAX_MODEL_CALLS - 1
            ? { type: "tool_result", tool_use_id: block.id, is_error: true, content: "Tool budget for this message is used up. Answer with what you have." }
            : await runTool(ctx, st, block),
        );
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    if (e instanceof ConvexError) throw e;
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    console.error("AI assistant call failed", status ?? "", e instanceof Error ? e.message.slice(0, 200) : "unknown");
    return reply("error", t(locale, "ai.error"));
  }

  const cards = st.presented.length
    ? await ctx.runQuery(internal.ai.data.validateCards, { userId, profileIds: st.presented.map((p) => p.profileId as Id<"profiles">) })
    : [];
  const withReasons = cards.map((profile) => ({
    profile,
    reason: redactPrivate(st.presented.find((p) => p.profileId === profile._id)?.reason ?? "").slice(0, 200),
  }));
  const message = refused ? t(locale, "ai.refused") : redactPrivate(finalText || (withReasons.length ? t(locale, "ai.cardsTitle") : t(locale, "ai.error")));

  await ctx.runMutation(internal.ai.data.saveTurn, {
    userId,
    channel: ch,
    conversationId: rotate ? null : convo._id,
    messages: JSON.stringify(messages),
    messageCount: messages.length,
    seenProfileIds: [...st.seen] as Id<"profiles">[],
    display: [
      { role: "user", text: redactPrivate(text), at: now },
      { role: "assistant", text: message, profileIds: withReasons.map((c) => c.profile._id), at: Date.now() },
    ],
    model,
    guidance,
  });
  return { reply: message, cards: withReasons, locale, status: "ok" };
}

/** Mini App / website chat. The user and platform come from the session, never from the client. */
export const sendMessage = action({
  args: { text: v.string() },
  handler: async (ctx, args): Promise<AssistantReply> => {
    const me = await ctx.runQuery(internal.ai.data.currentUser, {});
    return await respond(ctx, me.userId, me.channel, args.text.slice(0, MAX_INPUT_CHARS + 1));
  },
});

/** Telegram bot chat (the bot resolves the linked user from the authenticated webhook). */
export const respondInternal = internalAction({
  args: { userId: v.id("users"), channel: channelValidator, text: v.string() },
  handler: async (ctx, a): Promise<AssistantReply> => await respond(ctx, a.userId, a.channel, a.text),
});
