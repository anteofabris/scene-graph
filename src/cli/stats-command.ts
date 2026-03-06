import { closeDb, getDb } from '../db/index.js';
import { allMigrations, runMigrations } from '../migrations/index.js';
import { CATEGORIES } from '../classify/types.js';

interface CategoryRow {
  category: string;
  cnt: number;
  avg_conf: number;
}

export function statsCommand(): void {
  const db = getDb();

  try {
    runMigrations(db, allMigrations);

    const totalAccounts = (
      db.prepare('SELECT COUNT(*) as cnt FROM accounts').get() as { cnt: number }
    ).cnt;

    if (totalAccounts === 0) {
      console.log('No accounts in database. Run ingest first.');
      return;
    }

    console.log(`Total accounts: ${totalAccounts}\n`);

    // Best classification per account: prefer gemini over heuristic, latest wins
    // We pick the row with the highest rowid per (account_id) to get the most recent classification
    const categoryStats = db.prepare(`
      SELECT c.category, COUNT(*) as cnt, AVG(c.confidence) as avg_conf
      FROM classifications c
      INNER JOIN (
        SELECT account_id, MAX(
          CASE WHEN model = 'gemini' THEN 1 ELSE 0 END * 1000000 +
          CAST(strftime('%s', classified_at) AS INTEGER)
        ) as priority
        FROM classifications
        GROUP BY account_id
      ) best ON c.account_id = best.account_id
        AND (CASE WHEN c.model = 'gemini' THEN 1 ELSE 0 END * 1000000 +
             CAST(strftime('%s', c.classified_at) AS INTEGER)) = best.priority
      GROUP BY c.category
      ORDER BY cnt DESC
    `).all() as CategoryRow[];

    const classifiedCount = categoryStats.reduce((s, r) => s + r.cnt, 0);
    const unclassified = totalAccounts - classifiedCount;

    console.log('=== Classifications ===');
    console.log(`${'Category'.padEnd(20)} ${'Count'.padStart(6)} ${'Avg Conf'.padStart(10)}`);
    console.log('-'.repeat(38));

    for (const cat of CATEGORIES) {
      const row = categoryStats.find((r) => r.category === cat);
      if (row) {
        console.log(
          `${cat.padEnd(20)} ${String(row.cnt).padStart(6)} ${row.avg_conf.toFixed(3).padStart(10)}`,
        );
      } else {
        console.log(`${cat.padEnd(20)} ${String(0).padStart(6)} ${'—'.padStart(10)}`);
      }
    }

    if (unclassified > 0) {
      console.log(
        `${'(unclassified)'.padEnd(20)} ${String(unclassified).padStart(6)}`,
      );
    }

    // Unknown followers percentage
    const unknownFollowers = (
      db.prepare('SELECT COUNT(*) as cnt FROM accounts WHERE followers IS NULL').get() as { cnt: number }
    ).cnt;
    const pct = ((unknownFollowers / totalAccounts) * 100).toFixed(1);
    console.log(`\nUnknown followers: ${unknownFollowers}/${totalAccounts} (${pct}%)`);

    // Last run info
    const lastRun = db.prepare(
      "SELECT kind, started_at, finished_at FROM runs ORDER BY started_at DESC LIMIT 1",
    ).get() as { kind: string; started_at: string; finished_at: string | null } | undefined;

    if (lastRun) {
      console.log(`\nLast run: ${lastRun.kind} at ${lastRun.started_at}`);
    }
  } finally {
    closeDb();
  }
}
