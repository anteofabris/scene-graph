import { closeDb, getDb } from '../db/index.js';
import { resolveIngestSources, runIngest } from '../ingest/index.js';
import { allMigrations, runMigrations } from '../migrations/index.js';

interface IngestOpts {
  tags?: string;
  hashtagIds?: string;
  searchAndRegisterTags?: string;
  topN: string;
  recentN: string;
  dryRun: boolean;
}

export async function ingestCommand(opts: IngestOpts): Promise<void> {
  const topN = Number.parseInt(opts.topN, 10);
  const recentN = Number.parseInt(opts.recentN, 10);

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

    const sources = await resolveIngestSources(db, {
      tags: opts.tags,
      hashtagIds: opts.hashtagIds,
      searchAndRegisterTags: opts.searchAndRegisterTags,
    });

    if (sources.length === 0) {
      console.log('No hashtags to ingest.');
      return;
    }

    await runIngest(db, { sources, topN, recentN, dryRun: opts.dryRun });
  } catch (err) {
    console.error(`Ingest failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}
