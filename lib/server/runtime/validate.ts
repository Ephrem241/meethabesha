import { tableOfId } from "./ids";

/**
 * Checks function arguments against their Convex validators (the JSON form
 * from `exportArgs()`), as Convex does before running a function. Objects
 * may not carry fields the validator doesn't list.
 */
type V =
  | { type: "any" | "null" | "number" | "bigint" | "boolean" | "string" | "bytes" }
  | { type: "id"; tableName: string }
  | { type: "literal"; value: unknown }
  | { type: "array"; value: V }
  | { type: "record"; keys: V; values: { fieldType: V } }
  | { type: "object"; value: Record<string, { fieldType: V; optional: boolean }> }
  | { type: "union"; value: V[] };

export class ArgumentError extends Error {}

function literalValue(v: unknown): unknown {
  // Convex encodes bigint literals as {$integer: base64}; others are plain.
  return v;
}

function check(v: V, value: unknown, path: string): void {
  const fail = (what: string): never => {
    throw new ArgumentError(`Argument ${path || "value"} ${what}.`);
  };
  switch (v.type) {
    case "any":
      return;
    case "null":
      if (value !== null) fail("must be null");
      return;
    case "number":
      if (typeof value !== "number") fail("must be a number");
      return;
    case "bigint":
      if (typeof value !== "bigint") fail("must be an integer");
      return;
    case "boolean":
      if (typeof value !== "boolean") fail("must be a boolean");
      return;
    case "string":
      if (typeof value !== "string") fail("must be a string");
      return;
    case "bytes":
      if (!(value instanceof ArrayBuffer)) fail("must be bytes");
      return;
    case "id":
      if (typeof value !== "string" || tableOfId(value) !== v.tableName) fail(`must be an id of table ${v.tableName}`);
      return;
    case "literal":
      if (value !== literalValue(v.value)) fail(`must be ${JSON.stringify(v.value)}`);
      return;
    case "array":
      if (!Array.isArray(value)) fail("must be an array");
      (value as unknown[]).forEach((x, i) => check(v.value, x, `${path}[${i}]`));
      return;
    case "record":
      if (value === null || typeof value !== "object" || Array.isArray(value)) fail("must be an object");
      for (const [k, x] of Object.entries(value as object)) {
        check(v.keys, k, `${path}.${k} (key)`);
        if (x !== undefined) check(v.values.fieldType, x, `${path}.${k}`);
      }
      return;
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value) || value instanceof ArrayBuffer) fail("must be an object");
      const obj = value as Record<string, unknown>;
      for (const k of Object.keys(obj)) {
        if (obj[k] !== undefined && !(k in v.value)) fail(`has an unexpected field "${k}"`);
      }
      for (const [k, spec] of Object.entries(v.value)) {
        const x = obj[k];
        if (x === undefined) {
          if (!spec.optional) fail(`is missing the required field "${k}"`);
          continue;
        }
        check(spec.fieldType, x, path ? `${path}.${k}` : k);
      }
      return;
    }
    case "union": {
      for (const m of v.value) {
        try {
          check(m, value, path);
          return;
        } catch (e) {
          if (!(e instanceof ArgumentError)) throw e;
        }
      }
      fail("does not match any allowed type");
    }
  }
}

const cache = new WeakMap<object, V>();

/** Validates `args` for a registered function (throws ArgumentError). */
export function validateArgs(fn: { exportArgs?: () => string }, args: unknown) {
  if (!fn.exportArgs) return;
  let v = cache.get(fn);
  if (!v) {
    v = JSON.parse(fn.exportArgs()) as V;
    cache.set(fn, v);
  }
  check(v, args, "");
}
