import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { getAllHashtags, getHashtagsByNames, touchLastUsed, upsertHashtag } from '../db/hashtagsRepo.js';
import { IgClient } from '../instagram/client.js';
import { IgApiError } from '../instagram/http.js';
import type { HashtagMedia } from '../instagram/types.js';
import { batchUpsertFromHashtag, type IngestStats } from './store.js';

export interface IngestSource {
  tag: string;
  hashtagId: string;
}

export interface IngestOptions {
  sources: IngestSource[];
  topN: number;
  recentN: number;
  dryRun: boolean;
}

export interface IngestRunStats {
  tag: string;
  hashtagId: string;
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

/**
 * Resolve ingest sources from the different CLI modes.
 *
 * A) Default: all active hashtags from DB
 * B) --tags=a,b: specific tags from DB (must be registered)
 * C) --hashtagIds=id1,id2: raw IDs, no DB lookup
 * D) --searchAndRegisterTags=a,b: search API, register, then ingest
 */
export async function resolveIngestSources(
  db: Database.Database,
  opts: {
    tags?: string;
    hashtagIds?: string;
    searchAndRegisterTags?: string;
  },
): Promise<IngestSource[]> {
  // Mode D: search and register
  if (opts.searchAndRegisterTags) {
    const rawTags = parseCsv(opts.searchAndRegisterTags);
    const client = new IgClient();
    const sources: IngestSource[] = [];

    for (const tag of rawTags) {
      try {
        const hashtagId = await client.searchHashtagId(tag);
        upsertHashtag(db, tag, hashtagId);
        sources.push({ tag, hashtagId });
        console.log(`  Registered "${tag}" → ${hashtagId}`);
      } catch (err) {
        const msg = err instanceof IgApiError
          ? `API Error [${err.code}]: ${err.message}`
          : (err as Error).message;
        console.error(`  Failed to search "${tag}": ${msg}`);
      }
    }
    return sources;
  }

  // Mode C: explicit hashtag IDs
  if (opts.hashtagIds) {
    const ids = parseCsv(opts.hashtagIds);
    return ids.map((id, i) => ({ tag: `id_${i}`, hashtagId: id }));
  }

  // Mode B: specific tags from DB
  if (opts.tags) {
    const rawTags = parseCsv(opts.tags);
    const rows = getHashtagsByNames(db, rawTags);
    const found = new Map(rows.map((r) => [r.name, r.hashtag_id]));
    const sources: IngestSource[] = [];

    for (const tag of rawTags) {
      const hashtagId = found.get(tag);
      if (hashtagId) {
        sources.push({ tag, hashtagId });
      } else {
        console.error(`  Hashtag "${tag}" not in registry. Run: hashtags:register --tag=${tag}`);
      }
    }

    if (sources.length === 0) {
      throw new Error('None of the specified tags are registered. Use hashtags:register or hashtags:import first.');
    }
    return sources;
  }

  // Mode A: all hashtags from DB
  const all = getAllHashtags(db);
  if (all.length === 0) {
    throw new Error('No hashtags in registry. Use hashtags:import or hashtags:register to add some.');
  }
  return all.map((r) => ({ tag: r.name, hashtagId: r.hashtag_id }));
}

export async function runIngest(
  db: Database.Database,
  opts: IngestOptions,
): Promise<IngestResult> {
  const runId = randomUUID();
  const startedAt = new Date().toISOString();

  console.log(`\nIngest run: ${runId}`);
  console.log(`Hashtags: ${opts.sources.map((s) => `${s.tag} (${s.hashtagId})`).join(', ')}`);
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

  const usedTags: string[] = [];

  for (const source of opts.sources) {
    console.log(`--- #${source.tag} (${source.hashtagId}) ---`);

    const hStats: IngestRunStats = {
      tag: source.tag,
      hashtagId: source.hashtagId,
      top: null,
      recent: null,
    };

    if (opts.dryRun) {
      console.log(`  [dry-run] Would fetch top ${opts.topN} media using ID ${source.hashtagId}`);
      console.log(`  [dry-run] Would fetch recent ${opts.recentN} media using ID ${source.hashtagId}`);
      console.log('  [dry-run] Would upsert media + accounts + sources\n');
      allStats.push(hStats);
      continue;
    }

    try {
      const now = new Date().toISOString();

      // Fetch top media (using stored hashtag ID — no search call)
      if (opts.topN > 0) {
        console.log(`  Fetching top ${opts.topN} media...`);
        const topMedia = await client!.getHashtagTopMedia(source.hashtagId, opts.topN);
        console.log(`    API returned ${topMedia.length} items`);
        const topStats = batchUpsertFromHashtag(db, source.tag, 'top', topMedia, now);
        hStats.top = topStats;
        logFeedStats('top', topStats);
        totalMediaNew += topStats.mediaNew;
        totalMediaExisting += topStats.mediaExisting;
        totalAccountsNew += topStats.accountsNew;
        totalAccountsUpdated += topStats.accountsUpdated;
      }

      // Fetch recent media (using stored hashtag ID — no search call)
      if (opts.recentN > 0) {
        console.log(`  Fetching recent ${opts.recentN} media...`);
        const recentMedia = await client!.getHashtagRecentMedia(source.hashtagId, opts.recentN);
        console.log(`    API returned ${recentMedia.length} items`);
        const recentStats = batchUpsertFromHashtag(db, source.tag, 'recent', recentMedia, now);
        hStats.recent = recentStats;
        logFeedStats('recent', recentStats);
        totalMediaNew += recentStats.mediaNew;
        totalMediaExisting += recentStats.mediaExisting;
        totalAccountsNew += recentStats.accountsNew;
        totalAccountsUpdated += recentStats.accountsUpdated;
      }

      usedTags.push(source.tag);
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

  // Update last_used_at for tags that were successfully ingested
  if (!opts.dryRun && usedTags.length > 0) {
    touchLastUsed(db, usedTags);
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

function parseCsv(csv: string): string[] {
  return csv
    .split(',')
    .map((t) => t.trim().replace(/^#/, '').toLowerCase())
    .filter((t) => t.length > 0);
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
