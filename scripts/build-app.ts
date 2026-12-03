import { $ } from "bun";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import "./prisma-generate";

const root = path.resolve(import.meta.dir, "..");
const frontend = path.join(root, "frontend");
const dist = path.join(root, "dist");
await $`bun run tsc -b`.cwd(frontend);
await $`bun run vite build --outDir ${dist} --emptyOutDir`.cwd(frontend);
await $`bun scripts/copy-excalidraw-assets.mjs --outDir ${dist}`.cwd(frontend);

const client = path.join(root, "backend/src/generated/client");
const engines = (await readdir(client)).filter(name => name.includes("query_engine") && name.endsWith(".node"));
if (!engines.length) throw new Error("Prisma generated no query engines");
const target = path.join(dist, "_prisma");
await mkdir(target, { recursive: true });
for (const name of engines) {
  await copyFile(path.join(client, name), path.join(target, name));
}
