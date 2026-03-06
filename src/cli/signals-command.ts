import { closeDb, getDb } from '../db/index.js';
import { allMigrations, runMigrations } from '../migrations/index.js';
import { generateSignals } from '../signals/index.js';

interface SignalsOpts {
  viewportDays: string;
}

export function signalsCommand(opts: SignalsOpts): void {
  const viewportDays = Number.parseInt(opts.viewportDays, 10);

  console.log(`signals: viewportDays=${viewportDays}\n`);

  const db = getDb();

  try {
    runMigrations(db, allMigrations);

    const stats = generateSignals(db, viewportDays);

    console.log('=== Signal Generation Summary ===');
    console.log(`  Viewport accounts: ${stats.viewportAccounts}`);
    console.log(`  hashtag signals:   ${stats.hashtag}`);
    console.log(`  category signals:  ${stats.category}`);
    console.log(`  domain signals:    ${stats.domain}`);
    console.log(`  bio_kw signals:    ${stats.bio_kw}`);
    console.log(`  Total upserted:    ${stats.hashtag + stats.category + stats.domain + stats.bio_kw}`);
  } catch (err) {
    console.error(`Signal generation failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}
