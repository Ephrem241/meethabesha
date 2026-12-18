import { newId, tableOfId } from "./ids";
import type { Executor, Row } from "./sql";
import { tableInfo, type Column, type ColumnKind, type TableInfo } from "./tables";
import { compileFilter, deepClone, type filterBuilder } from "./values";

/**
 * Convex's `ctx.db` (reader and writer) on Postgres. Each table has one
 * column per document field (see scripts/migrate/gen_schema.py); `_id` is the
 * primary key and every Convex index exists as a btree on its fields plus
 * `_creationTime`.
 *
 * Index ranges and ordering run in SQL with Convex's semantics (missing
 * fields sort first, strings by code point). `.filter()` runs in memory on
 * the rows the index range returns, as it does in Convex.
 */

export type Doc = Record<string, unknown>;

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
const BATCH = 200;

class Params {
  values: (string | null)[] = [];

  /** A placeholder for `value`, cast to the column's type. */
  add(kind: ColumnKind, value: unknown): string {
    const n = this.values.length + 1;
    this.values.push(toParam(kind, value));
    switch (kind) {
      case "text":
        return `$${n}::text`;
      case "number":
        return `$${n}::text::double precision`;
      case "bigint":
        return `$${n}::text::bigint`;
      case "boolean":
        return `$${n}::text::boolean`;
      case "textArray":
        return `(case when $${n}::text::jsonb is null then null else array(select jsonb_array_elements_text($${n}::text::jsonb)) end)`;
      case "json":
        return `$${n}::text::jsonb`;
    }
  }
}

function toParam(kind: ColumnKind, value: unknown): string | null {
  if (value === undefined) return null;
  if (value === null) return kind === "json" ? "null" : null;
  switch (kind) {
    case "text":
      return String(value);
    case "number":
    case "bigint":
      return String(value);
    case "boolean":
      return value ? "true" : "false";
    case "textArray":
    case "json":
      return JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? Number(v) : v));
  }
}

function fromColumn(col: Column, value: unknown): unknown {
  if (value === null || value === undefined) return col.optional ? undefined : col.nullable ? null : undefined;
  switch (col.kind) {
    case "number":
      return typeof value === "number" ? value : Number(value);
    case "bigint":
      return typeof value === "bigint" ? value : BigInt(value as string);
    default:
      // jsonb arrives already decoded (a JSON string value is a JS string).
      return value;
  }
}

export function rowToDoc(info: TableInfo, row: Row): Doc {
  const doc: Doc = {};
  for (const [name, col] of info.columns) {
    if (!(name in row)) continue;
    const v = fromColumn(col, row[name]);
    if (v !== undefined) doc[name] = v;
  }
  return doc;
}

function sortExpr(info: TableInfo, field: string) {
  const col = info.columns.get(field);
  return col?.kind === "text" ? `${quote(field)} collate "C"` : quote(field);
}

type RangeOp = "eq" | "gt" | "gte" | "lt" | "lte";
type Range = { op: RangeOp; field: string; value: unknown };

type QueryState = {
  table: string;
  fields: string[] | null; // index fields; null for a search query
  ranges: Range[];
  search: { field: string; text: string } | null;
  order: "asc" | "desc";
  filters: ((doc: Doc) => boolean)[];
};

function rangeBuilder(ranges: Range[]) {
  const b = {
    eq: (field: string, value: unknown) => (ranges.push({ op: "eq", field, value }), b),
    gt: (field: string, value: unknown) => (ranges.push({ op: "gt", field, value }), b),
    gte: (field: string, value: unknown) => (ranges.push({ op: "gte", field, value }), b),
    lt: (field: string, value: unknown) => (ranges.push({ op: "lt", field, value }), b),
    lte: (field: string, value: unknown) => (ranges.push({ op: "lte", field, value }), b),
    search: () => b,
  };
  return b;
}

export class QueryImpl {
  constructor(
    private readonly db: DbImpl,
    private readonly s: QueryState,
  ) {}

  private with(patch: Partial<QueryState>) {
    return new QueryImpl(this.db, { ...this.s, ...patch });
  }

  fullTableScan() {
    return this;
  }

  withIndex(name: string, fn?: (q: ReturnType<typeof rangeBuilder>) => unknown) {
    const info = tableInfo(this.s.table);
    const fields = name === "by_creation_time" ? [] : name === "by_id" ? ["_id"] : info.indexes.get(name);
    if (!fields) throw new Error(`Index ${this.s.table}.${name} not found.`);
    const ranges: Range[] = [];
    if (fn) fn(rangeBuilder(ranges));
    return this.with({ fields, ranges });
  }

  withSearchIndex(name: string, fn: (q: unknown) => unknown) {
    const info = tableInfo(this.s.table);
    const idx = info.searchIndexes.get(name);
    if (!idx) throw new Error(`Search index ${this.s.table}.${name} not found.`);
    const ranges: Range[] = [];
    let search: QueryState["search"] = null;
    const b = rangeBuilder(ranges);
    b.search = ((field: string, text: string) => ((search = { field, text }), b)) as never;
    fn(b);
    return this.with({ fields: null, ranges, search, order: "desc" });
  }

  order(order: "asc" | "desc") {
    return this.with({ order });
  }

  filter(fn: (q: typeof filterBuilder) => unknown) {
    return this.with({ filters: [...this.s.filters, compileFilter(fn)] });
  }

  private sql(limit: number | null, offset: number) {
    const info = tableInfo(this.s.table);
    const params = new Params();
    const where: string[] = [];
    for (const r of this.s.ranges) {
      const col = info.columns.get(r.field);
      if (!col) throw new Error(`Unknown field ${this.s.table}.${r.field}`);
      const lhs = sortExpr(info, r.field);
      if (r.op === "eq") {
        where.push(r.value === undefined || r.value === null ? `${quote(r.field)} is null` : `${lhs} = ${params.add(col.kind, r.value)}`);
      } else {
        const op = { gt: ">", gte: ">=", lt: "<", lte: "<=" }[r.op];
        const cmp = `${lhs} ${op} ${params.add(col.kind, r.value)}`;
        // Missing values sort before everything, so they are inside every upper bound.
        where.push(r.op === "lt" || r.op === "lte" ? `(${cmp} or ${quote(r.field)} is null)` : cmp);
      }
    }
    let orderBy: string;
    if (this.s.search) {
      for (const term of this.s.search.text.split(/\s+/).filter(Boolean)) {
        const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        where.push(`${quote(this.s.search.field)} ilike ${params.add("text", pattern)}`);
      }
      orderBy = `"_creationTime" desc, "_id" desc`;
    } else {
      const dir = this.s.order === "desc" ? "desc nulls last" : "asc nulls first";
      const cols = [...(this.s.fields ?? []), "_creationTime"].filter((f, i, all) => all.indexOf(f) === i);
      orderBy = [...cols.map((f) => `${sortExpr(info, f)} ${dir}`), `"_id" ${this.s.order}`].join(", ");
    }
    let text = `select * from ${quote(this.s.table)}`;
    if (where.length) text += ` where ${where.join(" and ")}`;
    text += ` order by ${orderBy}`;
    if (limit !== null) text += ` limit ${limit}`;
    if (offset) text += ` offset ${offset}`;
    return { text, params: params.values };
  }

  private async fetch(limit: number | null, offset: number): Promise<Doc[]> {
    const { text, params } = this.sql(limit, offset);
    const info = tableInfo(this.s.table);
    const rows = await this.db.exec(text, params);
    return rows.map((r) => this.db.remember(rowToDoc(info, r)));
  }

  private matches(doc: Doc) {
    return this.s.filters.every((f) => f(doc));
  }

  /**
   * Up to `want` matching documents starting at raw row `offset`, and the raw
   * offset just after the last row read.
   */
  private async scan(want: number, offset: number): Promise<{ docs: Doc[]; next: number; done: boolean }> {
    if (!this.s.filters.length) {
      const docs = await this.fetch(want, offset);
      return { docs, next: offset + docs.length, done: docs.length < want };
    }
    const out: Doc[] = [];
    let pos = offset;
    for (;;) {
      const batch = await this.fetch(BATCH, pos);
      for (let i = 0; i < batch.length; i++) {
        if (this.matches(batch[i])) out.push(batch[i]);
        if (out.length === want) return { docs: out, next: pos + i + 1, done: false };
      }
      pos += batch.length;
      if (batch.length < BATCH) return { docs: out, next: pos, done: true };
    }
  }

  async collect(): Promise<Doc[]> {
    const docs = await this.fetch(null, 0);
    return docs.filter((d) => this.matches(d)).map(deepClone);
  }

  async take(n: number): Promise<Doc[]> {
    if (n <= 0) return [];
    return (await this.scan(n, 0)).docs.map(deepClone);
  }

  async first(): Promise<Doc | null> {
    const [d] = await this.take(1);
    return d ?? null;
  }

  async unique(): Promise<Doc | null> {
    const docs = await this.take(2);
    if (docs.length > 1) throw new Error(`unique() query on ${this.s.table} returned more than one document.`);
    return docs[0] ?? null;
  }

  async paginate(opts: { numItems: number; cursor: string | null }) {
    const start = opts.cursor ? Number.parseInt(opts.cursor, 10) || 0 : 0;
    const want = Math.max(1, Math.floor(opts.numItems));
    const { docs, next, done } = await this.scan(want, start);
    // A full page may also end the results; one cheap look ahead tells.
    const isDone = done || (await this.scan(1, next)).docs.length === 0;
    return { page: docs.map(deepClone), isDone, continueCursor: String(next) };
  }

  async *[Symbol.asyncIterator]() {
    let pos = 0;
    for (;;) {
      const batch = await this.fetch(BATCH, pos);
      for (const d of batch) if (this.matches(d)) yield deepClone(d);
      if (batch.length < BATCH) return;
      pos += batch.length;
    }
  }
}

function assertFields(info: TableInfo, value: Doc) {
  for (const k of Object.keys(value)) {
    if (k === "_id" || k === "_creationTime") continue;
    if (!info.columns.has(k)) throw new Error(`Field "${k}" is not in the schema of table "${info.name}".`);
  }
}

let lastCreation = 0;
function creationTime() {
  lastCreation = Math.max(Date.now(), lastCreation + 0.001);
  return lastCreation;
}

/** Storage metadata, Convex's `_storage` system table (stored in `files`). */
function fileDoc(row: Row) {
  return {
    _id: row._id as string,
    _creationTime: Number(row._creationTime),
    contentType: (row.contentType as string | null) ?? undefined,
    size: Number(row.size),
    sha256: (row.sha256 as string | null) ?? "",
  };
}

export class DbImpl {
  private cache = new Map<string, Doc | null>();

  constructor(
    readonly exec: Executor,
    private readonly writable: boolean,
  ) {}

  /** Keeps a copy of a fetched document for later `get`s in this transaction. */
  remember(doc: Doc): Doc {
    this.cache.set(doc._id as string, doc);
    return doc;
  }

  /** Accepts both `get(id)` and `get(table, id)`. */
  private split(a: unknown, b: unknown): { id: string; rest: boolean } {
    return typeof b === "string" && typeof a === "string" && tableInfoOrNull(a) ? { id: b, rest: true } : { id: a as string, rest: false };
  }

  async get(a: string, b?: string): Promise<Doc | null> {
    const { id } = this.split(a, b);
    const table = tableOfId(id);
    if (!table || table.startsWith("_") || !tableInfoOrNull(table)) return null;
    if (this.cache.has(id)) return deepClone(this.cache.get(id)!);
    const info = tableInfo(table);
    const rows = await this.exec(`select * from ${quote(table)} where "_id" = $1::text`, [id]);
    const doc = rows[0] ? rowToDoc(info, rows[0]) : null;
    this.cache.set(id, doc);
    return deepClone(doc);
  }

  query(table: string) {
    tableInfo(table);
    return new QueryImpl(this, { table, fields: [], ranges: [], search: null, order: "asc", filters: [] });
  }

  normalizeId(table: string, id: unknown): string | null {
    return tableOfId(id) === table ? (id as string) : null;
  }

  private assertWritable() {
    if (!this.writable) throw new Error("Writes are only allowed in mutations.");
  }

  async insert(table: string, value: Doc): Promise<string> {
    this.assertWritable();
    const info = tableInfo(table);
    assertFields(info, value);
    const doc: Doc = { ...value, _id: newId(table), _creationTime: creationTime() };
    const params = new Params();
    const cols: string[] = [];
    const vals: string[] = [];
    for (const [k, v] of Object.entries(doc)) {
      if (v === undefined) continue;
      cols.push(quote(k));
      vals.push(params.add(info.columns.get(k)!.kind, v));
    }
    await this.exec(`insert into ${quote(table)} (${cols.join(", ")}) values (${vals.join(", ")})`, params.values);
    this.cache.delete(doc._id as string); // Read back on the next get, as stored.
    return doc._id as string;
  }

  private async update(id: string, value: Doc, replace: boolean) {
    this.assertWritable();
    const table = tableOfId(id);
    if (!table || !tableInfoOrNull(table)) throw new Error(`Invalid document id "${id}".`);
    const info = tableInfo(table);
    assertFields(info, value);
    if (value._id !== undefined && value._id !== id) throw new Error("A document's _id cannot be changed.");
    const params = new Params();
    const sets: string[] = [];
    const fields = replace ? [...info.columns.keys()] : Object.keys(value);
    for (const k of fields) {
      if (k === "_id" || k === "_creationTime") continue;
      sets.push(`${quote(k)} = ${params.add(info.columns.get(k)!.kind, value[k])}`);
    }
    const idParam = params.add("text", id);
    const text = sets.length
      ? `update ${quote(table)} set ${sets.join(", ")} where "_id" = ${idParam} returning *`
      : `select * from ${quote(table)} where "_id" = ${idParam}`;
    const rows = await this.exec(text, params.values);
    if (!rows[0]) throw new Error(`Update on nonexistent document ID ${id}`);
    this.cache.set(id, rowToDoc(info, rows[0]));
  }

  patch(a: string, b: unknown, c?: Doc) {
    return typeof b === "string" ? this.update(b, c ?? {}, false) : this.update(a, (b ?? {}) as Doc, false);
  }

  replace(a: string, b: unknown, c?: Doc) {
    return typeof b === "string" ? this.update(b, c ?? {}, true) : this.update(a, (b ?? {}) as Doc, true);
  }

  async delete(a: string, b?: string) {
    this.assertWritable();
    const { id } = this.split(a, b);
    const table = tableOfId(id);
    if (!table || !tableInfoOrNull(table)) throw new Error(`Invalid document id "${id}".`);
    const rows = await this.exec(`delete from ${quote(table)} where "_id" = $1::text returning "_id"`, [id]);
    if (!rows[0]) throw new Error(`Delete on nonexistent document ID ${id}`);
    this.cache.set(id, null);
  }

  system = {
    get: async (id: string) => {
      if (tableOfId(id) !== "_storage") return null;
      const rows = await this.exec(`select * from "files" where "_id" = $1::text`, [id]);
      return rows[0] ? fileDoc(rows[0]) : null;
    },
    normalizeId: (table: string, id: unknown) => (tableOfId(id) === table ? (id as string) : null),
    query: (table: string) => {
      if (table !== "_storage") throw new Error(`System table ${table} is not available.`);
      const run = async () => (await this.exec(`select * from "files" order by "_creationTime"`, [])).map(fileDoc);
      return { collect: run, take: async (n: number) => (await run()).slice(0, n), first: async () => (await run())[0] ?? null };
    },
  };
}

function tableInfoOrNull(name: string): TableInfo | null {
  try {
    return tableInfo(name);
  } catch {
    return null;
  }
}
