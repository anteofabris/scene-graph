import type Database from 'better-sqlite3';
import { buildClusterReport, type ClusterSummary } from '../cluster/index.js';
import { ACTION_RECIPES, COMMENT_TEMPLATES, DECISION_RULES } from './templates.js';
import type { ActionBudget, DailyPlan, MiningRecipe, PlanOptions, SeedAccount } from './types.js';

const PREFERRED_CATEGORIES = new Set(['venue', 'festival', 'visual_aesthetic']);
const FOLLOWER_SWEET_MIN = 1000;
const FOLLOWER_SWEET_MAX = 8000;
const MIN_SEEDS = 10;
const MAX_SEEDS = 20;

export function generatePlan(db: Database.Database, opts: PlanOptions): DailyPlan {
  const clusters = buildClusterReport(db);

  if (clusters.length === 0) {
    throw new Error('No clusters found. Run the pipeline first: ingest -> classify -> signals -> edges -> cluster');
  }

  // 1. Choose focus cluster: highest "activity score" = avg edge weight * size
  const focusCluster = chooseFocusCluster(db, clusters);
  console.log(`Focus cluster: ${focusCluster.clusterId} (${focusCluster.size} members)`);

  // Compute avg edge weight for the focus cluster
  const memberIds = new Set(focusCluster.members.map((m) => m.accountId));
  const avgEdgeWeight = computeAvgEdgeWeight(db, memberIds);

  // 2. Pick seeds
  const seeds = pickSeeds(db, focusCluster, memberIds);
  console.log(`Selected ${seeds.length} seed accounts`);

  // 3. Compute budget breakdown
  const budget = computeBudget(opts, seeds.length);

  const plan: DailyPlan = {
    date: opts.date,
    generatedAt: new Date().toISOString(),
    focusCluster: {
      clusterId: focusCluster.clusterId,
      size: focusCluster.size,
      categoryMix: focusCluster.categoryMix,
      topHashtags: focusCluster.topHashtags.map((t) => t.tag),
      avgEdgeWeight,
    },
    budget,
    seeds,
    commentTemplates: COMMENT_TEMPLATES,
    decisionRules: DECISION_RULES,
    actionRecipes: ACTION_RECIPES,
  };

  return plan;
}

function chooseFocusCluster(db: Database.Database, clusters: ClusterSummary[]): ClusterSummary {
  // Score each cluster by: size * avg weighted degree of members (activity proxy)
  let best = clusters[0];
  let bestScore = -1;

  for (const c of clusters) {
    if (c.size < 3) continue; // skip tiny clusters
    const avgDegree = c.members.reduce((s, m) => s + m.weightedDegree, 0) / c.size;
    const score = c.size * avgDegree;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best;
}

function computeAvgEdgeWeight(db: Database.Database, memberIds: Set<string>): number {
  const edges = db.prepare(
    'SELECT account_id_a, account_id_b, weight FROM account_edges',
  ).all() as Array<{ account_id_a: string; account_id_b: string; weight: number }>;

  let sum = 0;
  let count = 0;
  for (const e of edges) {
    if (memberIds.has(e.account_id_a) && memberIds.has(e.account_id_b)) {
      sum += e.weight;
      count++;
    }
  }

  return count > 0 ? Math.round((sum / count) * 1000) / 1000 : 0;
}

function pickSeeds(
  db: Database.Database,
  cluster: ClusterSummary,
  memberIds: Set<string>,
): SeedAccount[] {
  // Load account details
  const placeholders = [...memberIds].map(() => '?').join(',');
  const accounts = db.prepare(
    `SELECT id, username, followers FROM accounts WHERE id IN (${placeholders})`,
  ).all(...memberIds) as Array<{ id: string; username: string; followers: number | null }>;

  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  // Load classifications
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
  `).all(...memberIds) as Array<{ account_id: string; category: string }>;

  const categoryMap = new Map(classRows.map((r) => [r.account_id, r.category]));

  // Score each member for seed selection
  const scored: Array<{ id: string; score: number }> = [];

  for (const member of cluster.members) {
    const acct = accountMap.get(member.accountId);
    if (!acct) continue;

    let score = 0;

    // Hub bonus: weighted degree
    score += member.weightedDegree * 2;

    // Category preference
    const cat = categoryMap.get(member.accountId) ?? 'other';
    if (PREFERRED_CATEGORIES.has(cat)) {
      score += 3;
    }

    // Follower sweet spot bonus
    if (acct.followers !== null) {
      if (acct.followers >= FOLLOWER_SWEET_MIN && acct.followers <= FOLLOWER_SWEET_MAX) {
        score += 4;
      } else if (acct.followers > FOLLOWER_SWEET_MAX) {
        score += 1; // still useful but harder to get noticed
      }
    } else {
      score += 2; // unknown followers — assume potentially good
    }

    scored.push({ id: member.accountId, score });
  }

  // Sort by score descending, take top MIN_SEEDS..MAX_SEEDS
  scored.sort((a, b) => b.score - a.score);
  const seedCount = Math.min(MAX_SEEDS, Math.max(MIN_SEEDS, scored.length));
  const topSeeds = scored.slice(0, seedCount);

  return topSeeds.map((s) => {
    const acct = accountMap.get(s.id)!;
    const member = cluster.members.find((m) => m.accountId === s.id)!;
    const cat = categoryMap.get(s.id) ?? 'other';

    return {
      accountId: s.id,
      username: acct.username,
      category: cat,
      followers: acct.followers,
      weightedDegree: member.weightedDegree,
      clusterId: cluster.clusterId,
      score: Math.round(s.score * 100) / 100,
      recipe: buildRecipe(acct.username, cat, acct.followers),
    };
  });
}

function buildRecipe(username: string, category: string, followers: number | null): MiningRecipe {
  const followerStr = followers !== null ? `~${followers} followers` : 'followers count unknown';
  const scanCount = followers !== null && followers < 3000 ? 30 : 50;

  return {
    instructions: [
      `Open instagram.com/${username} (${category}, ${followerStr})`,
      'Tap the Followers tab',
      `Scan the first ${scanCount} followers (or spend ~5 minutes)`,
      'For each follower that looks relevant to your scene:',
      '  - Check their bio and recent posts',
      '  - Apply the appropriate action tier (Light / Medium / Heavy)',
      '  - Use the decision rules below to choose the tier',
    ],
    timeEstimate: '5-8 minutes',
    followersToScan: scanCount,
  };
}

function computeBudget(opts: PlanOptions, seedCount: number): ActionBudget {
  // Distribute across tiers: 70% light, 20% medium, 10% heavy
  const totalActions = Math.floor(opts.budgetFollows);
  const heavy = Math.floor(totalActions * 0.10);
  const medium = Math.floor(totalActions * 0.20);
  const light = totalActions - heavy - medium;

  // Compute actual resource usage
  const totalFollows = light + medium + heavy;
  const totalLikes = light * 1 + medium * 2 + heavy * 2;
  const totalComments = heavy * 1;

  return {
    light,
    medium,
    heavy,
    totalFollows: Math.min(totalFollows, opts.budgetFollows),
    totalLikes: Math.min(totalLikes, opts.budgetLikes),
    totalComments: Math.min(totalComments, opts.budgetComments),
  };
}
