import type Database from 'better-sqlite3';

export interface Migration {
  id: string;
  up: (db: Database.Database) => void;
}

interface MigrationRecord {
  id: string;
  applied_at: string;
}

function ensureMigrationsTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id         TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
}

export function getAppliedMigrations(db: Database.Database): MigrationRecord[] {
  ensureMigrationsTable(db);
  return db.prepare('SELECT id, applied_at FROM _migrations ORDER BY id').all() as MigrationRecord[];
}

export function runMigrations(db: Database.Database, migrations: Migration[]): string[] {
  ensureMigrationsTable(db);

  const applied = new Set(
    getAppliedMigrations(db).map((r) => r.id),
  );

  const pending = migrations.filter((m) => !applied.has(m.id));

  if (pending.length === 0) {
    return [];
  }

  const results: string[] = [];

  const runAll = db.transaction(() => {
    for (const migration of pending) {
      migration.up(db);
      db.prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)').run(
        migration.id,
        new Date().toISOString(),
      );
      results.push(migration.id);
    }
  });

  runAll();
  return results;
}
