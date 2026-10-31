/**
 * Offline fallback for `npx convex codegen`.
 *
 * `npx convex dev` normally regenerates convex/_generated automatically. This
 * script produces the same files using the Convex CLI's own templates, for
 * environments where a Convex deployment is not reachable (e.g. CI sandboxes).
 * Prefer `npx convex dev` / `npx convex codegen` when you have a deployment.
 */
const fs = require("fs");
const path = require("path");
const T = (n) => require(path.join(__dirname, "..", "node_modules", "convex", "dist", "cjs", "cli", "codegen_templates", `${n}.js`));
const convexDir = path.join(__dirname, "..", "convex");
const out = path.join(convexDir, "_generated");

function walk(dir, rel = "") {
  const res = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name.startsWith("_")) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "tests") continue;
      res.push(...walk(path.join(dir, e.name), r));
    } else if (/\.(ts|js)$/.test(e.name) && !/^[^.]+\.[^.]+\.[^.]+$/.test(e.name) && !/\.config\.(ts|js)$/.test(e.name) && !["schema.ts", "test.setup.ts"].includes(e.name)) {
      res.push(r);
    }
  }
  return res;
}
const modules = walk(convexDir).sort();
fs.mkdirSync(out, { recursive: true });
const api = T("api").apiCodegen(modules, { useTypeScript: false });
fs.writeFileSync(path.join(out, "api.d.ts"), api.DTS);
fs.writeFileSync(path.join(out, "api.js"), api.JS);
const server = T("server").serverCodegen({ useTypeScript: false });
fs.writeFileSync(path.join(out, "server.d.ts"), server.DTS);
fs.writeFileSync(path.join(out, "server.js"), server.JS);
fs.writeFileSync(
  path.join(out, "dataModel.d.ts"),
  `${T("common").header("Generated data model types.")}
import type { DataModelFromSchemaDefinition, DocumentByName, TableNamesInDataModel, SystemTableNames } from "convex/server";
import type { GenericId } from "convex/values";
import schema from "../schema.js";

export type TableNames = TableNamesInDataModel<DataModel>;
export type Doc<TableName extends TableNames> = DocumentByName<DataModel, TableName>;
export type Id<TableName extends TableNames | SystemTableNames> = GenericId<TableName>;
export type DataModel = DataModelFromSchemaDefinition<typeof schema>;
`,
);
console.log(`Generated convex/_generated for ${modules.length} modules`);
