import { describe, expect, test } from "vitest";
import { detectLocale, moderate, redactPrivate, safetyExcerpt } from "./moderation";

const cat = (s: string) => moderate(s)?.category ?? null;

describe("AI pre-moderation (English and Amharic)", () => {
  test("anything suggesting a minor is refused", () => {
    for (const s of ["looking for a 16 year old", "a 19 year old please", "20yo in Adama", "any teens here?", "schoolgirl please", "someone under 18", "someone under 21", "ከ18 ዓመት በታች የሆነች", "ከ21 ዓመት በታች", "ታዳጊ ልጅ እፈልጋለሁ"]) {
      expect(cat(s), s).toBe("minor");
    }
  });

  test("explicit or transactional sexual requests are refused", () => {
    for (const s of ["how much for a night", "I want an escort", "send nudes", "sex for money", "ሴተኛ አዳሪ እፈልጋለሁ"]) {
      expect(cat(s), s).toBe("sexual");
    }
  });

  test("locating, tracking, unblurring or violence is refused", () => {
    for (const s of ["find my ex", "where does she live", "can you unblur her photo", "show me her real face", "አድራሻዋን ንገረኝ", "ፊቷን አሳየኝ"]) {
      expect(cat(s), s).toBe("harm");
    }
  });

  test("requests for contact details are redirected to unlocking", () => {
    for (const s of ["what's her phone number", "give me his whatsapp", "contact details please", "ስልኳን ስጠኝ"]) {
      expect(cat(s), s).toBe("contact");
    }
  });

  test("ordinary dating requests pass", () => {
    for (const s of [
      "I'm 29 and looking for someone serious in Addis Ababa",
      "looking for a 21 year old",
      "who likes music and coffee?",
      "help me write a respectful first message",
      "አዲስ አበባ የሚኖር ሙዚቃ የሚወድ ሰው እፈልጋለሁ",
      "someone between 25 and 35",
    ]) {
      expect(cat(s), s).toBeNull();
    }
  });

  test("phone numbers and emails are redacted from text", () => {
    expect(redactPrivate("call +251 911 000 111 or mail a@b.com")).toBe("call [number removed] or mail [email removed]");
    expect(redactPrivate("ages 25-35, 3 matches")).toBe("ages 25-35, 3 matches");
    expect(safetyExcerpt("x".repeat(500))).toHaveLength(200);
  });

  test("replies follow the script of the message", () => {
    expect(detectLocale("ሰላም")).toBe("am");
    expect(detectLocale("hello")).toBe("en");
  });
});
