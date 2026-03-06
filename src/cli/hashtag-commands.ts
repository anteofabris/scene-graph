import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { closeDb, getDb } from '../db/index.js';
import {
  deleteHashtag,
  getAllHashtags,
  getHashtagByName,
  getHashtagStats,
  upsertHashtag,
} from '../db/hashtagsRepo.js';
import { allMigrations, runMigrations } from '../migrations/index.js';
import { IgClient } from '../instagram/client.js';
import { IgApiError } from '../instagram/http.js';

function ensureMigrated(): ReturnType<typeof getDb> {
  const db = getDb();
  runMigrations(db, allMigrations);
  return db;
}

// --- hashtags:import ---

interface ImportOpts {
  file: string;
}

export async function hashtagsImportCommand(opts: ImportOpts): Promise<void> {
  const filePath = resolve(opts.file);
  if (!existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exitCode = 1;
    return;
  }

  const content = readFileSync(filePath, 'utf-8');
  const lines = content.split('\n').filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    console.error('CSV file is empty');
    process.exitCode = 1;
    return;
  }

  // Parse header
  const header = lines[0].toLowerCase().trim();
  if (!header.includes('name') || !header.includes('hashtag_id')) {
    console.error('CSV must have header: name,hashtag_id');
    process.exitCode = 1;
    return;
  }

  const db = ensureMigrated();
  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  try {
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',').map((p) => p.trim());
      if (parts.length < 2) {
        skipped++;
        continue;
      }

      const name = parts[0].replace(/^#/, '').toLowerCase();
      const hashtagId = parts[1];

      if (!name || !hashtagId) {
        skipped++;
        continue;
      }

      const result = upsertHashtag(db, name, hashtagId);
      if (result.action === 'inserted') {
        inserted++;
      } else {
        updated++;
      }
    }

    console.log(`Imported from ${filePath}`);
    console.log(`  Inserted: ${inserted}`);
    console.log(`  Updated: ${updated}`);
    console.log(`  Skipped: ${skipped}`);
  } finally {
    closeDb();
  }
}

// --- hashtags:register ---

interface RegisterOpts {
  tag: string;
  forceSearch: boolean;
}

export async function hashtagsRegisterCommand(opts: RegisterOpts): Promise<void> {
  const name = opts.tag.replace(/^#/, '').toLowerCase();
  const db = ensureMigrated();

  try {
    const existing = getHashtagByName(db, name);

    if (existing && !opts.forceSearch) {
      console.log(`Hashtag "${name}" already registered:`);
      printRow(existing);
      return;
    }

    if (existing) {
      console.log(`Re-searching "${name}" (--forceSearch)`);
    }

    const client = new IgClient();
    const hashtagId = await client.searchHashtagId(name);

    const result = upsertHashtag(db, name, hashtagId);
    console.log(`${result.action === 'inserted' ? 'Registered' : 'Updated'} hashtag "${name}" → ${hashtagId}`);
  } catch (err) {
    const msg = err instanceof IgApiError
      ? `API Error [${err.code}]: ${err.message}`
      : (err as Error).message;
    console.error(`Failed to register "${name}": ${msg}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}

// --- hashtags:register-bulk ---

interface RegisterBulkOpts {
  file: string;
  limit: string;
}

export async function hashtagsRegisterBulkCommand(opts: RegisterBulkOpts): Promise<void> {
  const filePath = resolve(opts.file);
  if (!existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exitCode = 1;
    return;
  }

  const tags = readFileSync(filePath, 'utf-8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((tag) => tag.replace(/^#/, '').toLowerCase());

  const uniqueTags = [...new Set(tags)];
  const limit = Number.parseInt(opts.limit, 10);

  const db = ensureMigrated();

  let searched = 0;
  let inserted = 0;
  let alreadyKnown = 0;
  let failed = 0;

  try {
    const client = new IgClient();

    for (const name of uniqueTags) {
      const existing = getHashtagByName(db, name);
      if (existing) {
        alreadyKnown++;
        console.log(`  [known] ${name} → ${existing.hashtag_id}`);
        continue;
      }

      if (searched >= limit) {
        console.log(`  [limit] Reached search limit (${limit}), stopping`);
        break;
      }

      try {
        const hashtagId = await client.searchHashtagId(name);
        upsertHashtag(db, name, hashtagId);
        searched++;
        inserted++;
        console.log(`  [new] ${name} → ${hashtagId}`);
      } catch (err) {
        failed++;
        const msg = err instanceof IgApiError
          ? `API Error [${err.code}]: ${err.message}`
          : (err as Error).message;
        console.log(`  [fail] ${name}: ${msg}`);
      }
    }

    console.log(`\nSummary:`);
    console.log(`  Searched: ${searched}`);
    console.log(`  Inserted: ${inserted}`);
    console.log(`  Already known: ${alreadyKnown}`);
    console.log(`  Failed: ${failed}`);
  } finally {
    closeDb();
  }
}

// --- hashtags:list ---

export async function hashtagsListCommand(): Promise<void> {
  const db = ensureMigrated();

  try {
    const rows = getAllHashtags(db);

    if (rows.length === 0) {
      console.log('No hashtags registered. Use hashtags:import or hashtags:register to add some.');
      return;
    }

    console.log(`${'NAME'.padEnd(25)} ${'HASHTAG_ID'.padEnd(20)} ${'FIRST_SEEN'.padEnd(22)} LAST_USED`);
    console.log('-'.repeat(90));

    for (const r of rows) {
      console.log(
        `${r.name.padEnd(25)} ${r.hashtag_id.padEnd(20)} ${r.first_seen.slice(0, 19).padEnd(22)} ${r.last_used?.slice(0, 19) ?? '-'}`,
      );
    }

    console.log(`\n${rows.length} hashtag(s) total`);
  } finally {
    closeDb();
  }
}

// --- hashtags:remove ---

interface RemoveOpts {
  tag: string;
}

export async function hashtagsRemoveCommand(opts: RemoveOpts): Promise<void> {
  const name = opts.tag.replace(/^#/, '').toLowerCase();
  const db = ensureMigrated();
  try {
    if (deleteHashtag(db, name)) {
      console.log(`Removed "${name}"`);
    } else {
      console.error(`Hashtag "${name}" not found`);
      process.exitCode = 1;
    }
  } finally {
    closeDb();
  }
}

// --- hashtags:stats ---

export async function hashtagsStatsCommand(): Promise<void> {
  const db = ensureMigrated();
  try {
    const stats = getHashtagStats(db);

    console.log('Hashtag Registry Stats');
    console.log(`  Total: ${stats.total}`);

    if (stats.recentlyUsed.length > 0) {
      console.log('  Recently used:');
      for (const r of stats.recentlyUsed) {
        console.log(`    ${r.name} — ${r.last_used?.slice(0, 19)}`);
      }
    }
  } finally {
    closeDb();
  }
}

// --- helpers ---

function printRow(r: { name: string; hashtag_id: string; first_seen: string; last_used: string | null }): void {
  console.log(`  name:       ${r.name}`);
  console.log(`  hashtag_id: ${r.hashtag_id}`);
  console.log(`  first_seen: ${r.first_seen}`);
  console.log(`  last_used:  ${r.last_used ?? '-'}`);
}
