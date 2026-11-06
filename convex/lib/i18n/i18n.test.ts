import { describe, expect, test } from "vitest";
import { dictionaries, localeFromLanguageCode, placeholders, t } from "./index";

describe("bot and Mini App translations", () => {
  test("Amharic defines exactly the English keys", () => {
    expect(Object.keys(dictionaries.am).sort()).toEqual(Object.keys(dictionaries.en).sort());
  });

  test("every Amharic string uses the same placeholders as English", () => {
    for (const key of Object.keys(dictionaries.en) as (keyof typeof dictionaries.en)[]) {
      expect(placeholders(dictionaries.am[key]), key).toEqual(placeholders(dictionaries.en[key]));
      expect(dictionaries.am[key].trim().length, key).toBeGreaterThan(0);
    }
  });

  test("interpolates variables and leaves unknown placeholders visible", () => {
    expect(t("en", "welcome.title", { site: "Meethabesha" })).toBe("Welcome to Meethabesha");
    expect(t("am", "welcome.title", { site: "Meethabesha" })).toContain("Meethabesha");
    expect(t("en", "welcome.title")).toBe("Welcome to {site}");
  });

  test("maps Telegram language codes", () => {
    expect(localeFromLanguageCode("am")).toBe("am");
    expect(localeFromLanguageCode("am-ET")).toBe("am");
    expect(localeFromLanguageCode("en")).toBe("en");
    expect(localeFromLanguageCode(undefined)).toBe("en");
    expect(localeFromLanguageCode("ru")).toBe("en");
  });
});
