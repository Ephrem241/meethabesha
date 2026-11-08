import { describe, expect, test } from "vitest";
import { stripUnlockCounts } from "./planFeatures";

describe("plan benefits", () => {
  test("lines that repeat a contact-unlock count are dropped; other benefits stay", () => {
    expect(
      stripUnlockCounts([
        "3 unique contact unlocks",
        "10 unique contact unlocks",
        "30 contact unlocks",
        "1 unique contact unlock",
        "Monthly subscription",
        "Priority support",
        "2 super vvip girls unlock",
        "Unlock contacts you like",
      ]),
    ).toEqual(["Monthly subscription", "Priority support", "Unlock contacts you like"]);
  });
});
