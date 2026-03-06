import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { IgClient } from '../instagram/client.js';
import { IgApiError } from '../instagram/http.js';
import type { HashtagMedia } from '../instagram/types.js';
import { batchUpsertFromHashtag, type IngestStats } from './store.js';

export interface IngestOptions {
  hashtags: string[];
  topN: number;
  recentN: number;
  dryRun: boolean;
}

export interface IngestRunStats {
  hashtag: string;
  hashtagId: string | null;
  top: IngestStats | null;
  recent: IngestStats | null;
  error?: string;
}

export interface IngestResult {
  runId: string;
  startedAt: string;
  finishedAt: string;
  hashtags: IngestRunStats[];
  totalMediaNew: number;
  totalMediaExisting: number;
  totalAccountsNew: number;
  totalAccountsUpdated: number;
}

export async function runIngest(
  db: Database.Database,
  opts: IngestOptions,
): Promise<IngestResult> {
  const runId = randomUUID();
  const startedAt = new Date().toISOString();

  console.log(`\nIngest run: ${runId}`);
  console.log(`Hashtags: ${opts.hashtags.join(', ')}`);
  console.log(`topN=${opts.topN}  recentN=${opts.recentN}  dryRun=${opts.dryRun}\n`);

  let client: IgClient | null = null;
  if (!opts.dryRun) {
    client = new IgClient();
  }

  // Record run start
  if (!opts.dryRun) {
    db.prepare(
      'INSERT INTO runs (run_id, kind, started_at) VALUES (?, ?, ?)',
    ).run(runId, 'ingest', startedAt);
  }

  const allStats: IngestRunStats[] = [];
  let totalMediaNew = 0;
  let totalMediaExisting = 0;
  let totalAccountsNew = 0;
  let totalAccountsUpdated = 0;

  for (const hashtag of opts.hashtags) {
    console.log(`--- #${hashtag} ---`);

    const hStats: IngestRunStats = {
      hashtag,
      hashtagId: null,
      top: null,
      recent: null,
    };

    if (opts.dryRun) {
      console.log('  [dry-run] Would search hashtag ID');
      console.log(`  [dry-run] Would fetch top ${opts.topN} media`);
      console.log(`  [dry-run] Would fetch recent ${opts.recentN} media`);
      console.log('  [dry-run] Would upsert media + accounts + sources\n');
      allStats.push(hStats);
      continue;
    }

    try {
      // 1. Search hashtag ID
      const hashtagId = await client!.searchHashtagId(hashtag);
      hStats.hashtagId = hashtagId;
      console.log(`  hashtag_id = ${hashtagId}`);

      const now = new Date().toISOString();

      // 2. Fetch top media
      if (opts.topN > 0) {
        console.log(`  Fetching top ${opts.topN} media...`);
        const topMedia = await client!.getHashtagTopMedia(hashtagId, opts.topN);
        console.log(`    API returned ${topMedia.length} items`);
        const topStats = batchUpsertFromHashtag(db, hashtag, 'top', topMedia, now);
        hStats.top = topStats;
        logFeedStats('top', topStats);
        totalMediaNew += topStats.mediaNew;
        totalMediaExisting += topStats.mediaExisting;
        totalAccountsNew += topStats.accountsNew;
        totalAccountsUpdated += topStats.accountsUpdated;
      }

      // 3. Fetch recent media
      if (opts.recentN > 0) {
        console.log(`  Fetching recent ${opts.recentN} media...`);
        const recentMedia = await client!.getHashtagRecentMedia(hashtagId, opts.recentN);
        console.log(`    API returned ${recentMedia.length} items`);
        const recentStats = batchUpsertFromHashtag(db, hashtag, 'recent', recentMedia, now);
        hStats.recent = recentStats;
        logFeedStats('recent', recentStats);
        totalMediaNew += recentStats.mediaNew;
        totalMediaExisting += recentStats.mediaExisting;
        totalAccountsNew += recentStats.accountsNew;
        totalAccountsUpdated += recentStats.accountsUpdated;
      }
    } catch (err) {
      const msg = err instanceof IgApiError
        ? `API Error [${err.code}]: ${err.message}`
        : (err as Error).message;
      hStats.error = msg;
      console.log(`  ERROR: ${msg}`);
    }

    console.log('');
    allStats.push(hStats);
  }

  const finishedAt = new Date().toISOString();

  // Record run end
  if (!opts.dryRun) {
    db.prepare(
      'UPDATE runs SET finished_at = ?, stats_json = ? WHERE run_id = ?',
    ).run(
      finishedAt,
      JSON.stringify({ totalMediaNew, totalMediaExisting, totalAccountsNew, totalAccountsUpdated }),
      runId,
    );
  }

  const result: IngestResult = {
    runId,
    startedAt,
    finishedAt,
    hashtags: allStats,
    totalMediaNew,
    totalMediaExisting,
    totalAccountsNew,
    totalAccountsUpdated,
  };

  // Summary
  console.log('=== Ingest Summary ===');
  console.log(`  Hashtags processed: ${allStats.length}`);
  console.log(`  Media: ${totalMediaNew} new, ${totalMediaExisting} existing`);
  console.log(`  Accounts: ${totalAccountsNew} new, ${totalAccountsUpdated} updated`);
  console.log(`  Run ID: ${runId}`);
  console.log(`  Duration: ${elapsed(startedAt, finishedAt)}`);

  return result;
}

function logFeedStats(label: string, stats: IngestStats): void {
  console.log(
    `    ${label}: ${stats.mediaNew} new media, ${stats.mediaExisting} existing` +
    ` | ${stats.accountsNew} new accounts, ${stats.accountsUpdated} updated` +
    ` | ${stats.sourcesInserted} sources`,
  );
}

function elapsed(start: string, end: string): string {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
