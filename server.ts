import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;
const dataDir = path.resolve(env.ACDE_APP_DATA || process.cwd());
const uploads = path.join(dataDir, "uploads");
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
mkdirSync(uploads, { recursive: true });

const secretsFile = path.join(dataDir, "secrets.json");
const keys = {
  jwtSecret: "JWT_SECRET",
  csrfSecret: "CSRF_SECRET",
  apiKeyHashPepper: "API_KEY_HASH_PEPPER",
} as const;

if (!existsSync(secretsFile)) {
  const secrets = Object.fromEntries(Object.keys(keys).map(key => [key, randomBytes(32).toString("hex")]));
  try {
    writeFileSync(secretsFile, JSON.stringify(secrets), { flag: "wx", mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
}

const saved = JSON.parse(readFileSync(secretsFile, "utf8"));
for (const [key, variable] of Object.entries(keys)) {
  if (typeof saved?.[key] !== "string" || !/^[a-f0-9]{64}$/i.test(saved[key])) {
    throw new Error(`Invalid ${key} in secrets.json`);
  }
  env[variable] ??= saved[key];
}
env.DATABASE_URL ??= `file:${path.join(dataDir, "excalidash.db")}`;
env.EXCALIDASH_UPLOAD_DIR ??= uploads;
env.FRONTEND_URL ??= "http://acde.local";
env.EXCALIDASH_LOCAL_DESKTOP ??= "true";
env.TRUST_PROXY ??= "false";
env.ENFORCE_HTTPS_REDIRECT ??= "false";
env.LISTEN_HOST ??= env.BACKEND_HOST || "127.0.0.1";
env.PORT ||= "8000";

function engineFilename(): string {
  const { platform, arch } = process;
  if (platform === "win32" && arch === "x64") return "query_engine-windows.dll.node";
  if (platform === "darwin" && (arch === "arm64" || arch === "x64")) {
    return `libquery_engine-darwin${arch === "arm64" ? "-arm64" : ""}.dylib.node`;
  }
  if (platform === "linux" && (arch === "arm64" || arch === "x64")) {
    const loader = arch === "arm64" ? "aarch64" : "x86_64";
    const maps = existsSync("/proc/self/maps") ? readFileSync("/proc/self/maps", "utf8") : "";
    const musl = /(?:ld-musl|libc\.musl)-/.test(maps) ||
      (!/\/libc\.so\.6\b/.test(maps) && existsSync(`/lib/ld-musl-${loader}.so.1`));
    const target = musl
      ? (arch === "arm64" ? "linux-musl-arm64" : "linux-musl")
      : (arch === "arm64" ? "linux-arm64" : "debian");
    return `libquery_engine-${target}-openssl-3.0.x.so.node`;
  }
  throw new Error(`Unsupported Prisma engine platform: ${platform}/${arch}`);
}

if (!env.PRISMA_QUERY_ENGINE_LIBRARY) {
  const filename = engineFilename();
  const baseDir = import.meta.dir ?? path.dirname(fileURLToPath(import.meta.url));
  const dirs = ["../web/_prisma", "./backend/src/generated/client"];
  const candidates = dirs.map(dir => path.resolve(baseDir, dir, filename));
  const engine = candidates.find(candidate => existsSync(candidate));
  if (!engine) throw new Error(`Prisma query engine not found: ${candidates.join(", ")}`);
  env.PRISMA_QUERY_ENGINE_LIBRARY = engine;
}

const { startServer } = await import("./backend/src/index");
await startServer();
