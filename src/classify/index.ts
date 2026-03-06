import type Database from 'better-sqlite3';
import { loadConfig } from '../config.js';
import { classifyWithGemini } from './gemini.js';
import { classifyHeuristic } from './heuristic.js';
import type { AccountRow, ClassificationResult } from './types.js';

export interface ClassifyOptions {
  viewportDays: number;
  minConfidence: number;
  force: boolean;
}

export interface ClassifyStats {
  total: number;
  skippedCached: number;
  heuristicOnly: number;
  geminiFallback: number;
  geminiErrors: number;
}

export async function runClassification(
  db: Database.Database,
  opts: ClassifyOptions,
): Promise<ClassifyStats> {
  const cfg = loadConfig();
  const geminiCacheDays = cfg.geminiCacheDays;
  const hasGemini = !!cfg.geminiApiKey;

  // Get accounts seen within the viewport
  const cutoff = new Date(Date.now() - opts.viewportDays * 86_400_000).toISOString();
  const accounts = db.prepare(
    'SELECT id, username, name, bio, website, business_category, followers FROM accounts WHERE last_seen >= ?',
  ).all(cutoff) as AccountRow[];

  console.log(`Accounts in viewport (${opts.viewportDays} days): ${accounts.length}`);
  if (!hasGemini) {
    console.log('GEMINI_API_KEY not set — heuristic-only mode\n');
  } else {
    console.log(`Gemini model: ${cfg.geminiModel} | cache: ${geminiCacheDays} days\n`);
  }

  const stats: ClassifyStats = {
    total: accounts.length,
    skippedCached: 0,
    heuristicOnly: 0,
    geminiFallback: 0,
    geminiErrors: 0,
  };

  const insertClassification = db.prepare(`
    INSERT INTO classifications (account_id, category, confidence, evidence_json, model, classified_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, model, classified_at) DO UPDATE SET
      category = excluded.category,
      confidence = excluded.confidence,
      evidence_json = excluded.evidence_json
  `);

  for (const account of accounts) {
    // Stage A: heuristic
    const heuristic = classifyHeuristic(account);

    const now = new Date().toISOString();
    insertClassification.run(
      account.id,
      heuristic.category,
      heuristic.confidence,
      JSON.stringify(heuristic.evidence),
      'heuristic',
      now,
    );

    // Check if Gemini fallback is needed
    if (heuristic.confidence >= opts.minConfidence) {
      stats.heuristicOnly++;
      continue;
    }

    // Stage B: Gemini fallback
    if (!hasGemini) {
      stats.heuristicOnly++;
      continue;
    }

    // Check Gemini cache unless --force
    if (!opts.force) {
      const cacheCutoff = new Date(Date.now() - geminiCacheDays * 86_400_000).toISOString();
      const cached = db.prepare(
        'SELECT 1 FROM classifications WHERE account_id = ? AND model = ? AND classified_at >= ?',
      ).get(account.id, 'gemini', cacheCutoff);

      if (cached) {
        stats.skippedCached++;
        continue;
      }
    }

    // Call Gemini
    try {
      console.log(`  Gemini: @${account.username} (heuristic=${heuristic.category}@${heuristic.confidence.toFixed(2)})`);
      const gemResult = await classifyWithGemini(account);

      const gemNow = new Date().toISOString();
      insertClassification.run(
        account.id,
        gemResult.category,
        gemResult.confidence,
        JSON.stringify(gemResult.evidence),
        'gemini',
        gemNow,
      );

      stats.geminiFallback++;
    } catch (err) {
      console.log(`  Gemini error for @${account.username}: ${(err as Error).message}`);
      stats.geminiErrors++;
    }
  }

  return stats;
}
