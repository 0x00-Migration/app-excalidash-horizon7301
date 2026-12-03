import { randomUUID } from "node:crypto";
import { PrismaClient } from "../generated/client";
import { sqliteMigrations } from "./sqliteMigrations.generated";

// Use Prisma Migrate's ledger so databases can move between the CLI and Dopame.
export async function ensureSqliteMigrations(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    id TEXT PRIMARY KEY NOT NULL,
    checksum TEXT NOT NULL,
    finished_at DATETIME,
    migration_name TEXT NOT NULL,
    logs TEXT,
    rolled_back_at DATETIME,
    started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    applied_steps_count INTEGER UNSIGNED NOT NULL DEFAULT 0
  )`;
  const history = await prisma.$queryRaw<{ name: string; complete: bigint }[]>`
    SELECT migration_name AS name, finished_at IS NOT NULL AS complete
    FROM _prisma_migrations WHERE rolled_back_at IS NULL`;
  for (const entry of history) {
    if (!Number(entry.complete)) throw new Error(`Unresolved Prisma migration: ${entry.name}`);
  }
  const done = new Set(history.map(entry => entry.name));
  const pending = sqliteMigrations.filter(migration => !done.has(migration.name));
  if (!pending.length) return;

  // foreign_keys is connection-local. Isolate the rebuilds from the app pool,
  // including when an operator explicitly configured more than one connection.
  const databases = await prisma.$queryRaw<{ name: string; file: string }[]>`PRAGMA database_list`;
  const file = databases.find(db => db.name === "main")?.file;
  const client = file
    ? new PrismaClient({ datasourceUrl: `file:${file}?connection_limit=1&socket_timeout=30` })
    : prisma;
  try {
    for (const migration of pending) {
      if (migration.rebuild) await client.$executeRaw`PRAGMA foreign_keys=OFF`;
      try {
        await client.$transaction(async tx => {
          // Acquire the writer lock before checking a concurrent starter's work.
          // This row and every DDL/DML statement become visible in one commit.
          const id = randomUUID();
          const inserted = await tx.$executeRaw`
            INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at)
            SELECT ${id}, ${migration.checksum}, ${migration.name}, ${new Date()}
            WHERE NOT EXISTS (
              SELECT 1 FROM _prisma_migrations
              WHERE migration_name = ${migration.name} AND rolled_back_at IS NULL
            )`;
          if (!inserted) return;
          for (const statement of migration.statements) {
            await tx.$executeRawUnsafe(statement);
          }
          if (migration.rebuild) {
            const violations = await tx.$queryRaw<unknown[]>`PRAGMA foreign_key_check`;
            if (violations.length) throw new Error("Foreign-key check failed");
          }
          await tx.$executeRaw`UPDATE _prisma_migrations
            SET finished_at = ${new Date()}, applied_steps_count = 1 WHERE id = ${id}`;
        }, { timeout: 120_000, maxWait: 30_000 });
      } catch (cause) {
        throw new Error(`SQLite migration failed: ${migration.name}`, { cause });
      } finally {
        if (migration.rebuild) await client.$executeRaw`PRAGMA foreign_keys=ON`;
      }
    }
  } finally {
    if (client !== prisma) await client.$disconnect();
  }
}
