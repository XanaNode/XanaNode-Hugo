import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const hugoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const coreRoot = process.env.XANANODE_SDK_ROOT || [path.resolve(hugoRoot, "vendor", "xananode-core"), path.resolve(hugoRoot, "..", "XanaNode-Core-SDK")].find(root => fs.existsSync(path.join(root, "src", "viewer-engine.js")));
if (!coreRoot) throw new Error("Initialize vendor/xananode-core or set XANANODE_SDK_ROOT");
const mappings = [
  {
    from: path.join(coreRoot, "src", "browser.js"),
    to: path.join(hugoRoot, "static", "js", "browser.js")
  },
  {
    from: path.join(coreRoot, "src", "projection.js"),
    to: path.join(hugoRoot, "static", "js", "projection.js")
  },
  {
    from: path.join(coreRoot, "src", "viewer-engine.js"),
    to: path.join(hugoRoot, "static", "js", "viewer-engine.js")
  },
  {
    from: path.join(coreRoot, "src", "viewer-shell.js"),
    to: path.join(hugoRoot, "static", "js", "viewer-shell.js")
  },
  {
    from: path.join(coreRoot, "src", "viewer-graph.js"),
    to: path.join(hugoRoot, "static", "js", "viewer-graph.js")
  },
  {
    from: path.join(coreRoot, "src", "viewer-runtime.js"),
    to: path.join(hugoRoot, "static", "js", "viewer-runtime.js")
  },
  {
    from: path.join(coreRoot, "src", "viewer-app.js"),
    to: path.join(hugoRoot, "static", "js", "viewer-app.js")
  },
  {
    from: path.join(coreRoot, "src", "viewer.css"),
    to: path.join(hugoRoot, "assets", "css", "viewer.css")
  }
];

for (const mapping of [...mappings]) {
  if (mapping.to.endsWith(".js")) mappings.push({ ...mapping, to: path.join(hugoRoot, "assets", "js", path.basename(mapping.to)) });
}

let changed = false;
for (const mapping of mappings) {
  if (!fs.existsSync(mapping.from)) {
    throw new Error(`Missing Core viewer runtime source: ${mapping.from}`);
  }
  fs.mkdirSync(path.dirname(mapping.to), { recursive: true });
  const source = fs.readFileSync(mapping.from, "utf8");
  const current = fs.existsSync(mapping.to) ? fs.readFileSync(mapping.to, "utf8") : null;
  if (current !== source) {
    fs.writeFileSync(mapping.to, source, "utf8");
    changed = true;
    console.log(`synced ${path.relative(hugoRoot, mapping.to)} <- ${path.relative(hugoRoot, mapping.from)}`);
  }
}

if (!changed) {
  console.log("viewer runtime already matches Core");
}
