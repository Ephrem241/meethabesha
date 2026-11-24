import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { createUser, errorCode, setup } from "./testHelpers.test-utils";

async function world() {
  const t = setup();
  const admin = await createUser(t, { email: "admin@test.local", role: "admin", name: "Admin Abebe" });
  const user = await createUser(t, { email: "user@test.local", name: "Free User" });
  return { t, admin, user };
}

describe("customer support chat", () => {
  test("any signed-in user (no membership) starts a conversation; later messages continue it", async () => {
    const { user } = await world();
    expect(await user.as.query(api.support.myConversation, {})).toBeNull();

    const first = await user.as.mutation(api.support.send, { content: "  I can't sign in  ", topic: "account", startedOn: "/plans" });
    expect(first.created).toBe(true);
    const again = await user.as.mutation(api.support.send, { content: "Still stuck" });
    expect(again).toEqual({ conversationId: first.conversationId, created: false });

    const mine = await user.as.query(api.support.myConversation, {});
    expect(mine?.topic).toBe("account");
    expect(mine?.status).toBe("open");
    expect(mine?.messages.map((m) => [m.content, m.mine])).toEqual([
      ["I can't sign in", true],
      ["Still stuck", true],
    ]);
  });

  test("signed-out visitors and inactive accounts cannot write; empty messages are rejected", async () => {
    const { t, user } = await world();
    await expect(t.mutation(api.support.send, { content: "hello" })).rejects.toThrow();
    expect(await errorCode(user.as.mutation(api.support.send, { content: "   " }))).toBe("EMPTY_MESSAGE");
    await t.run((ctx) => ctx.db.patch(user.id, { status: "suspended" }));
    expect(await errorCode(user.as.mutation(api.support.send, { content: "hello" }))).toBe("SUSPENDED");
  });

  test("staff reply, unread counters, read receipts and status flow", async () => {
    const { admin, user } = await world();
    const { conversationId } = await user.as.mutation(api.support.send, { content: "Payment pending for 2 days", topic: "payment" });

    expect(await admin.as.query(api.support.adminUnreadCount, {})).toBe(1);
    const list = await admin.as.query(api.support.adminList, { status: "open" });
    expect(list.map((c) => [c.member.email, c.topic, c.unread])).toEqual([["user@test.local", "payment", 1]]);

    await admin.as.mutation(api.support.markRead, { conversationId });
    expect(await admin.as.query(api.support.adminUnreadCount, {})).toBe(0);

    await admin.as.mutation(api.support.adminReply, { conversationId, content: "We approved it just now." });
    expect(await user.as.query(api.support.myUnreadCount, {})).toBe(1);
    const view = await user.as.query(api.support.myConversation, {});
    expect(view?.status).toBe("pending");
    // The user sees the team, never the staff member's name.
    expect(view?.messages[view.messages.length - 1]).toMatchObject({ content: "We approved it just now.", mine: false, senderName: null });
    expect(view?.messages[0].isRead).toBe(true);

    await user.as.mutation(api.support.markRead, { conversationId });
    expect(await user.as.query(api.support.myUnreadCount, {})).toBe(0);

    const staffView = await admin.as.query(api.support.adminGet, { conversationId });
    expect(staffView?.messages[staffView.messages.length - 1]?.senderName).toBe("Admin Abebe");
    expect(staffView?.member?.email).toBe("user@test.local");
  });

  test("after a conversation is resolved, the next message starts a new one", async () => {
    const { admin, user } = await world();
    const first = await user.as.mutation(api.support.send, { content: "Question one" });
    await admin.as.mutation(api.support.adminSetStatus, { conversationId: first.conversationId, status: "resolved" });
    expect((await user.as.query(api.support.myConversation, {}))?.status).toBe("resolved");

    const second = await user.as.mutation(api.support.send, { content: "Question two", topic: "membership" });
    expect(second.created).toBe(true);
    expect(second.conversationId).not.toBe(first.conversationId);
    const mine = await user.as.query(api.support.myConversation, {});
    expect(mine?.messages.map((m) => m.content)).toEqual(["Question two"]);
  });

  test("conversations are private: other users and moderators cannot read or act on them", async () => {
    const { t, user } = await world();
    const other = await createUser(t, { email: "other@test.local" });
    const mod = await createUser(t, { email: "mod@test.local", role: "moderator" });
    const { conversationId } = await user.as.mutation(api.support.send, { content: "private" });

    expect(await other.as.query(api.support.myConversation, {})).toBeNull();
    expect(await errorCode(other.as.mutation(api.support.markRead, { conversationId }))).toBe("NOT_FOUND");
    expect(await errorCode(other.as.mutation(api.support.adminReply, { conversationId, content: "hi" }))).not.toBeNull();
    expect(await errorCode(mod.as.query(api.support.adminList, {}))).not.toBeNull();
    expect(await errorCode(user.as.mutation(api.support.adminSetStatus, { conversationId, status: "resolved" }))).not.toBeNull();
  });

  test("assignment only to active support staff", async () => {
    const { admin, user } = await world();
    const { conversationId } = await user.as.mutation(api.support.send, { content: "hi" });
    expect(await errorCode(admin.as.mutation(api.support.adminAssign, { conversationId, adminId: user.id }))).toBe("INVALID_ASSIGNEE");
    await admin.as.mutation(api.support.adminAssign, { conversationId, adminId: admin.id });
    const mine = await admin.as.query(api.support.adminList, { assignedToMe: true });
    expect(mine).toHaveLength(1);
  });
});
