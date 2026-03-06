import type Database from 'better-sqlite3';
import { loadConfig } from '../config.js';

export interface EdgeStats {
  viewportAccounts: number;
  signalGroups: number;
  signalGroupsSkipped: number;
  pairsConsidered: number;
  edgesWritten: number;
}

interface SignalRow {
  account_id: string;
  signal_type: string;
  signal_value: string;
  weight: number;
}

interface SharedSignal {
  type: string;
  value: string;
  inc: number;
}

export function computeEdges(
  db: Database.Database,
  viewportDays: number,
): EdgeStats {
  const cfg = loadConfig();
  const seedConfMin = Number.parseFloat(process.env.SEED_CONFIDENCE_MIN ?? '0.7');
  const seedFollowerMin = Number.parseInt(process.env.SEED_FOLLOWER_MIN ?? '500', 10);
  const seedFollowerMax = Number.parseInt(process.env.SEED_FOLLOWER_MAX ?? '15000', 10);
  const hashtagMaxDf = Number.parseInt(process.env.HASHTAG_MAX_DF ?? '150', 10);
  const biokwMaxDf = Number.parseInt(process.env.BIOKW_MAX_DF ?? '200', 10);
  const domainMaxDf = Number.parseInt(process.env.DOMAIN_MAX_DF ?? '300', 10);
  const edgeMinWeight = Number.parseFloat(process.env.EDGE_MIN_WEIGHT ?? '0.5');

  const cutoff = new Date(Date.now() - viewportDays * 86_400_000).toISOString();
  const now = new Date().toISOString();

  // 1. Build viewport account set: category != other, confidence >= min, follower range, last_seen
  const viewportAccountIds = new Set<string>();

  const seedRows = db.prepare(`
    SELECT c.account_id
    FROM classifications c
    JOIN accounts a ON a.id = c.account_id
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
    WHERE a.last_seen >= ?
      AND c.category != 'other'
      AND c.confidence >= ?
      AND (a.followers IS NULL OR (a.followers >= ? AND a.followers <= ?))
  `).all(cutoff, seedConfMin, seedFollowerMin, seedFollowerMax) as Array<{ account_id: string }>;

  for (const row of seedRows) {
    viewportAccountIds.add(row.account_id);
  }

  const N = viewportAccountIds.size;

  console.log(`Viewport: ${N} accounts (confidence>=${seedConfMin}, followers ${seedFollowerMin}-${seedFollowerMax} or unknown)`);

  if (N < 2) {
    console.log('Not enough accounts for edge computation.');
    return { viewportAccounts: N, signalGroups: 0, signalGroupsSkipped: 0, pairsConsidered: 0, edgesWritten: 0 };
  }

  // 2. Load signals for viewport accounts
  const placeholders = [...viewportAccountIds].map(() => '?').join(',');
  const signals = db.prepare(`
    SELECT account_id, signal_type, signal_value, weight
    FROM account_signals
    WHERE account_id IN (${placeholders})
      AND signal_type IN ('hashtag', 'category', 'domain', 'bio_kw')
  `).all(...viewportAccountIds) as SignalRow[];

  // 3. Group signals by (type, value) → set of account_ids
  const groups = new Map<string, { type: string; value: string; weight: number; accounts: Set<string> }>();
  for (const s of signals) {
    const key = `${s.signal_type}:${s.signal_value}`;
    let group = groups.get(key);
    if (!group) {
      group = { type: s.signal_type, value: s.signal_value, weight: s.weight, accounts: new Set() };
      groups.set(key, group);
    }
    group.accounts.add(s.account_id);
  }

  // 4. Compute df and filter
  const dfThresholds: Record<string, number> = {
    hashtag: hashtagMaxDf,
    bio_kw: biokwMaxDf,
    domain: domainMaxDf,
    category: Number.MAX_SAFE_INTEGER, // always included
  };

  let signalGroupsSkipped = 0;
  const validGroups: Array<{ type: string; value: string; weight: number; accounts: string[]; df: number }> = [];

  for (const [, group] of groups) {
    const df = group.accounts.size;
    const maxDf = dfThresholds[group.type] ?? 100;
    if (df > maxDf) {
      signalGroupsSkipped++;
      continue;
    }
    if (df < 2) continue; // need at least 2 accounts to form a pair
    validGroups.push({
      type: group.type,
      value: group.value,
      weight: group.weight,
      accounts: [...group.accounts].sort(),
      df,
    });
  }

  console.log(`Signal groups: ${groups.size} total, ${validGroups.length} valid, ${signalGroupsSkipped} skipped (over df threshold)`);

  // 5. Accumulate edge weights from signal groups (not N^2 global)
  // Key: "a|b" where a < b (canonical order)
  const edgeWeights = new Map<string, { weight: number; signals: SharedSignal[] }>();
  let pairsConsidered = 0;

  for (const group of validGroups) {
    const inc = group.weight * Math.log(N / group.df);
    const accts = group.accounts;

    for (let i = 0; i < accts.length; i++) {
      for (let j = i + 1; j < accts.length; j++) {
        const key = `${accts[i]}|${accts[j]}`; // already sorted
        let edge = edgeWeights.get(key);
        if (!edge) {
          edge = { weight: 0, signals: [] };
          edgeWeights.set(key, edge);
          pairsConsidered++;
        }
        edge.weight += inc;
        edge.signals.push({ type: group.type, value: group.value, inc });
      }
    }
  }

  console.log(`Pairs considered: ${pairsConsidered}`);

  // 6. Filter by min weight, build evidence, persist
  const batch = db.transaction(() => {
    // Clear existing edges for a clean run
    db.prepare('DELETE FROM account_edges').run();

    const insert = db.prepare(`
      INSERT INTO account_edges (account_id_a, account_id_b, weight, evidence_json, computed_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    let edgesWritten = 0;

    for (const [key, edge] of edgeWeights) {
      if (edge.weight < edgeMinWeight) continue;

      const [a, b] = key.split('|');

      // Keep top 8 strongest shared signals
      const topSignals = edge.signals
        .sort((x, y) => y.inc - x.inc)
        .slice(0, 8)
        .map((s) => ({ type: s.type, value: s.value, inc: Math.round(s.inc * 1000) / 1000 }));

      insert.run(a, b, Math.round(edge.weight * 1000) / 1000, JSON.stringify(topSignals), now);
      edgesWritten++;
    }

    return edgesWritten;
  });

  const edgesWritten = batch();

  return {
    viewportAccounts: N,
    signalGroups: validGroups.length,
    signalGroupsSkipped,
    pairsConsidered,
    edgesWritten,
  };
}
