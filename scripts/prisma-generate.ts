import { $ } from "bun";
import path from "node:path";

const backend = path.resolve(import.meta.dir, "../backend");
await $`bun run prisma generate`.cwd(backend);
