import schema from "@/convex/schema";

/**
 * Column information for each table, read from convex/schema.ts. The Postgres
 * tables were generated from the same schema (scripts/migrate/gen_schema.py),
 * with the same type mapping as `columnKind` here.
 */
export type ColumnKind = "text" | "number" | "bigint" | "boolean" | "textArray" | "json";

type ValidatorJson = { type: string; value?: unknown; tableName?: string };
type FieldJson = { fieldType: ValidatorJson; optional: boolean };

export type Column = { kind: ColumnKind; optional: boolean; nullable: boolean };
export type TableInfo = {
  name: string;
  columns: Map<string, Column>;
  indexes: Map<string, string[]>;
  searchIndexes: Map<string, { searchField: string; filterFields: string[] }>;
};

function isTexty(t: ValidatorJson): boolean {
  if (t.type === "string" || t.type === "id") return true;
  if (t.type === "literal") return typeof t.value === "string";
  if (t.type === "union") {
    const members = t.value as ValidatorJson[];
    return members.every((m) => isTexty(m) || m.type === "null") && members.some(isTexty);
  }
  return false;
}

function columnKind(t: ValidatorJson): ColumnKind {
  if (isTexty(t)) return "text";
  if (t.type === "number") return "number";
  if (t.type === "bigint") return "bigint";
  if (t.type === "boolean") return "boolean";
  if (t.type === "array" && isTexty(t.value as ValidatorJson)) return "textArray";
  return "json";
}

function allowsNull(t: ValidatorJson): boolean {
  if (t.type === "null" || t.type === "any") return true;
  if (t.type === "union") return (t.value as ValidatorJson[]).some(allowsNull);
  return false;
}

type TableDef = {
  validator: { json: { type: string; value: Record<string, FieldJson> } };
  indexes: { indexDescriptor: string; fields: string[] }[];
  searchIndexes: { indexDescriptor: string; searchField: string; filterFields: string[] }[];
};

let cache: Map<string, TableInfo> | null = null;

export function tables(): Map<string, TableInfo> {
  if (cache) return cache;
  const out = new Map<string, TableInfo>();
  const defs = (schema as unknown as { tables: Record<string, TableDef> }).tables;
  for (const [name, def] of Object.entries(defs)) {
    const columns = new Map<string, Column>();
    for (const [field, spec] of Object.entries(def.validator.json.value)) {
      columns.set(field, { kind: columnKind(spec.fieldType), optional: spec.optional, nullable: allowsNull(spec.fieldType) });
    }
    columns.set("_id", { kind: "text", optional: false, nullable: false });
    columns.set("_creationTime", { kind: "number", optional: false, nullable: false });
    out.set(name, {
      name,
      columns,
      indexes: new Map(def.indexes.map((i) => [i.indexDescriptor, i.fields])),
      searchIndexes: new Map(def.searchIndexes.map((s) => [s.indexDescriptor, { searchField: s.searchField, filterFields: s.filterFields }])),
    });
  }
  cache = out;
  return out;
}

export function tableInfo(name: string): TableInfo {
  const t = tables().get(name);
  if (!t) throw new Error(`Unknown table "${name}"`);
  return t;
}
