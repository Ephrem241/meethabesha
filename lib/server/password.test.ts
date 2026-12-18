import { describe, expect, test } from "vitest";
import { hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  test("accepts hashes made by Convex Auth (Lucia Scrypt), so existing passwords keep working", async () => {
    // Made by Convex Auth's hasher (lucia Scrypt) for the password "Selam2024!".
    const hash = "0adbe90fab80542e71555648a5b42d3e:4ed9e8ef790063f790e6310115638a75e30d52daca13175677a61ea8dfbd4d3343deed02aa1f2b35dd4c876c22bcdd6fae4039c88b5c379a04c303913878002c";
    expect(await verifyPassword(hash, "Selam2024!")).toBe(true);
    expect(await verifyPassword(hash, "selam2024!")).toBe(false);
  });

  test("new hashes use the same format and verify correctly", async () => {
    const hash = await hashPassword("Abebe 123 ጤና");
    expect(hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(await verifyPassword(hash, "Abebe 123 ጤና")).toBe(true);
    expect(await verifyPassword(hash, "wrong")).toBe(false);
  });

  test("malformed hashes are refused", async () => {
    expect(await verifyPassword("", "x")).toBe(false);
    expect(await verifyPassword("abc", "x")).toBe(false);
    expect(await verifyPassword("aa:zz", "x")).toBe(false);
  });
});
