import { closeDb, getDb } from '../db/index.js';
import { allMigrations, getAppliedMigrations, runMigrations } from '../migrations/index.js';
import { loadConfig } from '../config.js';

const TABLES = [
  'accounts',
  'media',
  'sources',
  'classifications',
  'account_signals',
  'account_edges',
  'clusters',
  'cluster_membership',
  'runs',
  'hashtags',
] as const;

export function dbMigrateCommand(): void {
  const cfg = loadConfig();
  console.log(`Database: ${cfg.dbPath}`);

  const db = getDb();

  try {
    const applied = runMigrations(db, allMigrations);

    if (applied.length === 0) {
      console.log('All migrations already applied.');
    } else {
      console.log(`Applied ${applied.length} migration(s):`);
      for (const id of applied) {
        console.log(`  + ${id}`);
      }
    }
  } finally {
    closeDb();
  }
}

export function dbStatusCommand(): void {
  const cfg = loadConfig();
  console.log(`Database: ${cfg.dbPath}\n`);

  const db = getDb();

  try {
    const applied = getAppliedMigrations(db);

    console.log('=== Migrations ===');
    if (applied.length === 0) {
      console.log('  No migrations applied yet. Run: npm run cli -- db:migrate');
    } else {
      for (const m of applied) {
        console.log(`  [x] ${m.id}  (${m.applied_at})`);
      }
    }

    const pending = allMigrations.filter(
      (m) => !applied.some((a) => a.id === m.id),
    );
    for (const m of pending) {
      console.log(`  [ ] ${m.id}  (pending)`);
    }

    // Show table row counts only if migrations have been applied
    if (applied.length > 0) {
      console.log('\n=== Tables ===');
      for (const table of TABLES) {
        try {
          const row = db.prepare(`SELECT COUNT(*) as cnt FROM ${table}`).get() as { cnt: number };
          console.log(`  ${table}: ${row.cnt} rows`);
        } catch {
          console.log(`  ${table}: (not found)`);
        }
      }
    }
  } finally {
    closeDb();
  }
}
