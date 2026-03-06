import { closeDb, getDb } from '../db/index.js';
import { runIngest } from '../ingest/index.js';
import { resolveHashtags } from '../ingest/hashtags.js';
import { allMigrations, runMigrations } from '../migrations/index.js';

interface IngestOpts {
  hashtags?: string;
  maxHashtags: string;
  topN: string;
  recentN: string;
  dryRun: boolean;
}

export async function ingestCommand(opts: IngestOpts): Promise<void> {
  const maxHashtags = Number.parseInt(opts.maxHashtags, 10);
  const topN = Number.parseInt(opts.topN, 10);
  const recentN = Number.parseInt(opts.recentN, 10);

  let hashtags: string[];
  try {
    hashtags = resolveHashtags(opts.hashtags, maxHashtags);
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
    return;
  }

  if (opts.dryRun) {
    console.log('[dry-run] No network calls or DB writes will be performed.\n');
  }

  const db = getDb();

  try {
    // Auto-migrate before ingesting
    if (!opts.dryRun) {
      const applied = runMigrations(db, allMigrations);
      if (applied.length > 0) {
        console.log(`Auto-applied ${applied.length} migration(s)`);
      }
    }

    await runIngest(db, { hashtags, topN, recentN, dryRun: opts.dryRun });
  } catch (err) {
    console.error(`Ingest failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}
