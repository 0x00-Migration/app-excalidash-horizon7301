import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
function resolveFonts() {
  try {
    const manifest = require.resolve("@excalidraw/excalidraw/package.json");
    return path.join(path.dirname(manifest), "dist/prod/fonts");
  } catch (error) {
    // 0.18.1 exports its JS entry in dist/{dev,prod}, but hides package.json.
    if (!["ERR_PACKAGE_PATH_NOT_EXPORTED", "MODULE_NOT_FOUND"].includes(error.code)) throw error;
    const entry = require.resolve("@excalidraw/excalidraw");
    return path.resolve(path.dirname(entry), "../prod/fonts");
  }
}
const fonts = resolveFonts();
const args = process.argv.slice(2);
const targets = [];
if (args.includes("--public")) targets.push(path.join(frontend, "public"));
if (args.includes("--dist")) targets.push(path.join(frontend, "dist"));
if (args.includes("--outDir")) {
  const dir = args[args.indexOf("--outDir") + 1];
  if (!dir || dir.startsWith("--")) throw new Error("--outDir requires a directory");
  targets.push(path.resolve(dir));
}
if (!targets.length) targets.push(path.join(frontend, "dist"));
for (const dir of targets) {
  await fs.cp(fonts, path.join(dir, "fonts"), { recursive: true });
}
