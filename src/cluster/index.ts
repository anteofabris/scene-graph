import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { louvain, type LouvainResult, type WeightedEdge } from './louvain.js';

export interface ClusterRunStats {
  edgeCount: number;
  nodeCount: number;
  clusterCount: number;
  modularity: number;
  passes: number;
  clusterRunId: string;
}

export interface ClusterSummary {
  clusterId: string;
  size: number;
  members: Array<{ accountId: string; username: string; weightedDegree: number }>;
  categoryMix: Record<string, number>;
  topHashtags: Array<{ tag: string; count: number }>;
  hubs: Array<{ accountId: string; username: string; weightedDegree: number }>;
}

export function runClustering(
  db: Database.Database,
  viewportDays: number,
): ClusterRunStats {
  const edgeMinWeight = Number.parseFloat(process.env.EDGE_MIN_WEIGHT ?? '0.5');
  const resolution = Number.parseFloat(process.env.LOUVAIN_RESOLUTION ?? '1.0');

  // Load edges
  const edgeRows = db.prepare(
    'SELECT account_id_a, account_id_b, weight FROM account_edges WHERE weight >= ?',
  ).all(edgeMinWeight) as Array<{ account_id_a: string; account_id_b: string; weight: number }>;

  const edges: WeightedEdge[] = edgeRows.map((r) => ({
    a: r.account_id_a,
    b: r.account_id_b,
    weight: r.weight,
  }));

  console.log(`Loaded ${edges.length} edges`);

  if (edges.length === 0) {
    console.log('No edges to cluster.');
    return { edgeCount: 0, nodeCount: 0, clusterCount: 0, modularity: 0, passes: 0, clusterRunId: '' };
  }

  // Run Louvain
  const result = louvain(edges, resolution);

  // Count clusters
  const clusterIds = new Set(result.communities.values());
  console.log(`Louvain: ${clusterIds.size} communities, modularity=${result.modularity.toFixed(4)}, passes=${result.passes}`);

  // Persist
  const clusterRunId = randomUUID();
  const startedAt = new Date().toISOString();

  const paramsJson = JSON.stringify({ resolution, edgeMinWeight, viewportDays });

  db.prepare(
    'INSERT INTO clusters (cluster_run_id, algorithm, params_json, started_at, finished_at) VALUES (?, ?, ?, ?, ?)',
  ).run(clusterRunId, 'louvain', paramsJson, startedAt, new Date().toISOString());

  const insertMember = db.prepare(
    'INSERT INTO cluster_membership (cluster_run_id, cluster_id, account_id) VALUES (?, ?, ?)',
  );

  const batch = db.transaction(() => {
    for (const [accountId, clusterId] of result.communities) {
      insertMember.run(clusterRunId, clusterId, accountId);
    }
  });

  batch();

  return {
    edgeCount: edges.length,
    nodeCount: result.communities.size,
    clusterCount: clusterIds.size,
    modularity: result.modularity,
    passes: result.passes,
    clusterRunId,
  };
}

export function buildClusterReport(db: Database.Database): ClusterSummary[] {
  // Get latest cluster run
  const latestRun = db.prepare(
    'SELECT cluster_run_id FROM clusters ORDER BY finished_at DESC LIMIT 1',
  ).get() as { cluster_run_id: string } | undefined;

  if (!latestRun) return [];

  const runId = latestRun.cluster_run_id;

  // Load membership
  const members = db.prepare(
    'SELECT cluster_id, account_id FROM cluster_membership WHERE cluster_run_id = ?',
  ).all(runId) as Array<{ cluster_id: string; account_id: string }>;

  // Group by cluster
  const clusterMap = new Map<string, string[]>();
  for (const m of members) {
    let arr = clusterMap.get(m.cluster_id);
    if (!arr) {
      arr = [];
      clusterMap.set(m.cluster_id, arr);
    }
    arr.push(m.account_id);
  }

  // Load edges for weighted degree
  const allEdges = db.prepare(
    'SELECT account_id_a, account_id_b, weight FROM account_edges',
  ).all() as Array<{ account_id_a: string; account_id_b: string; weight: number }>;

  const degree = new Map<string, number>();
  for (const e of allEdges) {
    degree.set(e.account_id_a, (degree.get(e.account_id_a) ?? 0) + e.weight);
    degree.set(e.account_id_b, (degree.get(e.account_id_b) ?? 0) + e.weight);
  }

  // Load usernames
  const accountIds = new Set(members.map((m) => m.account_id));
  const usernames = new Map<string, string>();
  if (accountIds.size > 0) {
    const placeholders = [...accountIds].map(() => '?').join(',');
    const rows = db.prepare(
      `SELECT id, username FROM accounts WHERE id IN (${placeholders})`,
    ).all(...accountIds) as Array<{ id: string; username: string }>;
    for (const r of rows) usernames.set(r.id, r.username);
  }

  // Load latest classifications
  const classifications = new Map<string, string>();
  if (accountIds.size > 0) {
    const placeholders = [...accountIds].map(() => '?').join(',');
    const classRows = db.prepare(`
      SELECT c.account_id, c.category
      FROM classifications c
      INNER JOIN (
        SELECT account_id, MAX(
          CASE WHEN model = 'gemini' THEN 1 ELSE 0 END * 1000000 +
          CAST(strftime('%s', classified_at) AS INTEGER)
        ) as priority
        FROM classifications
        WHERE account_id IN (${placeholders})
        GROUP BY account_id
      ) best ON c.account_id = best.account_id
        AND (CASE WHEN c.model = 'gemini' THEN 1 ELSE 0 END * 1000000 +
             CAST(strftime('%s', c.classified_at) AS INTEGER)) = best.priority
    `).all(...accountIds) as Array<{ account_id: string; category: string }>;
    for (const r of classRows) classifications.set(r.account_id, r.category);
  }

  // Load hashtag signals
  const hashtagSignals = new Map<string, string[]>();
  if (accountIds.size > 0) {
    const placeholders = [...accountIds].map(() => '?').join(',');
    const sigRows = db.prepare(
      `SELECT account_id, signal_value FROM account_signals WHERE account_id IN (${placeholders}) AND signal_type = 'hashtag'`,
    ).all(...accountIds) as Array<{ account_id: string; signal_value: string }>;
    for (const r of sigRows) {
      let arr = hashtagSignals.get(r.account_id);
      if (!arr) {
        arr = [];
        hashtagSignals.set(r.account_id, arr);
      }
      arr.push(r.signal_value);
    }
  }

  // Build summaries
  const summaries: ClusterSummary[] = [];

  for (const [clusterId, accountList] of clusterMap) {
    const memberDetails = accountList.map((id) => ({
      accountId: id,
      username: usernames.get(id) ?? id,
      weightedDegree: degree.get(id) ?? 0,
    }));

    // Category mix
    const catMix: Record<string, number> = {};
    for (const id of accountList) {
      const cat = classifications.get(id) ?? 'unknown';
      catMix[cat] = (catMix[cat] ?? 0) + 1;
    }

    // Top hashtags
    const tagCounts = new Map<string, number>();
    for (const id of accountList) {
      const tags = hashtagSignals.get(id) ?? [];
      for (const t of tags) {
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }
    const topHashtags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag, count]) => ({ tag, count }));

    // Hubs: top 5 by weighted degree within cluster
    const hubs = [...memberDetails]
      .sort((a, b) => b.weightedDegree - a.weightedDegree)
      .slice(0, 5);

    summaries.push({
      clusterId,
      size: accountList.length,
      members: memberDetails,
      categoryMix: catMix,
      topHashtags,
      hubs,
    });
  }

  // Sort by size descending
  summaries.sort((a, b) => b.size - a.size);

  return summaries;
}
