/**
 * Convex's ordering of values, used by in-memory filters: undefined < null <
 * bigint < number < boolean < string < bytes < array < object. Strings compare
 * by UTF-8 bytes (code points), like `COLLATE "C"` in the SQL this runtime emits.
 */
function rank(v: unknown): number {
  if (v === undefined) return 0;
  if (v === null) return 1;
  if (typeof v === "bigint") return 2;
  if (typeof v === "number") return 3;
  if (typeof v === "boolean") return 4;
  if (typeof v === "string") return 5;
  if (v instanceof ArrayBuffer) return 6;
  if (Array.isArray(v)) return 7;
  return 8;
}

function compareStrings(a: string, b: string): number {
  // Code point order equals UTF-8 byte order.
  const ai = a[Symbol.iterator]();
  const bi = b[Symbol.iterator]();
  for (;;) {
    const x = ai.next();
    const y = bi.next();
    if (x.done || y.done) return x.done && y.done ? 0 : x.done ? -1 : 1;
    const d = x.value.codePointAt(0)! - y.value.codePointAt(0)!;
    if (d !== 0) return d < 0 ? -1 : 1;
  }
}

export function compareValues(a: unknown, b: unknown): number {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  switch (ra) {
    case 0:
    case 1:
      return 0;
    case 2:
    case 3: {
      const x = a as number;
      const y = b as number;
      if (Number.isNaN(x) || Number.isNaN(y)) return Number.isNaN(x) === Number.isNaN(y) ? 0 : Number.isNaN(x) ? 1 : -1;
      return x < y ? -1 : x > y ? 1 : 0;
    }
    case 4:
      return a === b ? 0 : a ? 1 : -1;
    case 5:
      return compareStrings(a as string, b as string);
    case 6: {
      const x = new Uint8Array(a as ArrayBuffer);
      const y = new Uint8Array(b as ArrayBuffer);
      for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
      return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
    }
    case 7: {
      const x = a as unknown[];
      const y = b as unknown[];
      for (let i = 0; i < Math.min(x.length, y.length); i++) {
        const c = compareValues(x[i], y[i]);
        if (c !== 0) return c;
      }
      return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
    }
    default: {
      const x = Object.entries(a as object).filter(([, v]) => v !== undefined).sort(([k1], [k2]) => compareStrings(k1, k2));
      const y = Object.entries(b as object).filter(([, v]) => v !== undefined).sort(([k1], [k2]) => compareStrings(k1, k2));
      for (let i = 0; i < Math.min(x.length, y.length); i++) {
        const k = compareStrings(x[i][0], y[i][0]);
        if (k !== 0) return k;
        const c = compareValues(x[i][1], y[i][1]);
        if (c !== 0) return c;
      }
      return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
    }
  }
}

type Expr = (doc: Record<string, unknown>) => unknown;
type Operand = Expr | unknown;

const EXPR = Symbol("expr");
type TaggedExpr = Expr & { [EXPR]: true };

function expr(fn: Expr): TaggedExpr {
  return Object.assign(fn, { [EXPR]: true as const });
}

function evalOperand(x: Operand, doc: Record<string, unknown>): unknown {
  return typeof x === "function" && (x as TaggedExpr)[EXPR] ? (x as Expr)(doc) : x;
}

function getPath(doc: Record<string, unknown>, path: string): unknown {
  let cur: unknown = doc;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object" || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** The `q` passed to `.filter(q => ...)`, evaluated in memory against each document. */
export const filterBuilder = {
  field: (path: string) => expr((doc) => getPath(doc, path)),
  eq: (a: Operand, b: Operand) => expr((d) => compareValues(evalOperand(a, d), evalOperand(b, d)) === 0),
  neq: (a: Operand, b: Operand) => expr((d) => compareValues(evalOperand(a, d), evalOperand(b, d)) !== 0),
  lt: (a: Operand, b: Operand) => expr((d) => compareValues(evalOperand(a, d), evalOperand(b, d)) < 0),
  lte: (a: Operand, b: Operand) => expr((d) => compareValues(evalOperand(a, d), evalOperand(b, d)) <= 0),
  gt: (a: Operand, b: Operand) => expr((d) => compareValues(evalOperand(a, d), evalOperand(b, d)) > 0),
  gte: (a: Operand, b: Operand) => expr((d) => compareValues(evalOperand(a, d), evalOperand(b, d)) >= 0),
  and: (...xs: Operand[]) => expr((d) => xs.every((x) => evalOperand(x, d) === true)),
  or: (...xs: Operand[]) => expr((d) => xs.some((x) => evalOperand(x, d) === true)),
  not: (x: Operand) => expr((d) => evalOperand(x, d) !== true),
  add: (a: Operand, b: Operand) => expr((d) => (evalOperand(a, d) as number) + (evalOperand(b, d) as number)),
  sub: (a: Operand, b: Operand) => expr((d) => (evalOperand(a, d) as number) - (evalOperand(b, d) as number)),
  mul: (a: Operand, b: Operand) => expr((d) => (evalOperand(a, d) as number) * (evalOperand(b, d) as number)),
  div: (a: Operand, b: Operand) => expr((d) => (evalOperand(a, d) as number) / (evalOperand(b, d) as number)),
  mod: (a: Operand, b: Operand) => expr((d) => (evalOperand(a, d) as number) % (evalOperand(b, d) as number)),
  neg: (a: Operand) => expr((d) => -(evalOperand(a, d) as number)),
};

export function compileFilter(fn: (q: typeof filterBuilder) => unknown): (doc: Record<string, unknown>) => boolean {
  const e = fn(filterBuilder);
  return (doc) => evalOperand(e, doc) === true;
}

export function deepClone<T>(v: T): T {
  return v === null || typeof v !== "object" ? v : structuredClone(v);
}
