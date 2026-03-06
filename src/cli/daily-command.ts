import { closeDb, getDb } from '../db/index.js';
import { getAllHashtags } from '../db/hashtagsRepo.js';
import { allMigrations, runMigrations } from '../migrations/index.js';
import { runIngest } from '../ingest/index.js';
import { runClassification } from '../classify/index.js';
import { generateSignals } from '../signals/index.js';
import { computeEdges } from '../edges/index.js';
import { runClustering } from '../cluster/index.js';
import { generatePlan } from '../planner/index.js';
import { writePlanOutputs } from '../planner/render.js';
import { sendPlanEmail } from '../email/index.js';
import { loadConfig } from '../config.js';

interface DailyOpts {
  refreshHashtags: string;
  topN: string;
  recentN: string;
  budgetFollows: string;
  budgetLikes: string;
  budgetComments: string;
  viewportDays: string;
  ignoreSleepWindow: boolean;
}

function inSleepWindow(): boolean {
  const hour = new Date().getHours();
  return hour >= 2 && hour < 8;
}

export async function dailyCommand(opts: DailyOpts): Promise<void> {
  const startedAt = new Date();
  const date = startedAt.toISOString().split('T')[0];

  console.log(`=== Daily Pipeline - ${date} ===\n`);

  // Sleep window check
  if (!opts.ignoreSleepWindow && inSleepWindow()) {
    console.log('Inside sleep window (02:00-08:00 local). Use --ignoreSleepWindow to override.');
    return;
  }

  const viewportDays = Number.parseInt(opts.viewportDays, 10);
  const maxHashtags = Number.parseInt(opts.refreshHashtags, 10);
  const topN = Number.parseInt(opts.topN, 10);
  const recentN = Number.parseInt(opts.recentN, 10);
  const budgetFollows = Number.parseInt(opts.budgetFollows, 10);
  const budgetLikes = Number.parseInt(opts.budgetLikes, 10);
  const budgetComments = Number.parseInt(opts.budgetComments, 10);
  const cfg = loadConfig();

  const db = getDb();

  try {
    // 1. Migrate
    step('db:migrate');
    const applied = runMigrations(db, allMigrations);
    if (applied.length > 0) console.log(`  Applied ${applied.length} migration(s)`);
    stepDone();

    // 2. Ingest (light refresh from hashtag registry)
    if (cfg.igAccessToken && cfg.igUserId) {
      step('ingest');
      const registeredHashtags = getAllHashtags(db);

      if (registeredHashtags.length === 0) {
        console.log('  No hashtags in registry, skipping ingest');
        console.log('  Use hashtags:import or hashtags:register to add hashtags');
      } else {
        const sources = registeredHashtags
          .slice(0, maxHashtags)
          .map((r) => ({ tag: r.name, hashtagId: r.hashtag_id }));
        console.log(`  Using ${sources.length} hashtag(s) from registry`);
        await runIngest(db, { sources, topN, recentN, dryRun: false });
      }
      stepDone();
    } else {
      console.log('[skip] ingest — IG credentials not configured\n');
    }

    // 3. Classify
    step('classify');
    const classStats = await runClassification(db, {
      viewportDays,
      minConfidence: 0.7,
      force: false,
    });
    console.log(`  ${classStats.total} accounts, ${classStats.heuristicOnly} heuristic, ${classStats.geminiFallback} gemini`);
    stepDone();

    // 4. Signals
    step('signals');
    const sigStats = generateSignals(db, viewportDays);
    console.log(`  ${sigStats.hashtag + sigStats.category + sigStats.domain + sigStats.bio_kw} signals`);
    stepDone();

    // 5. Edges
    step('edges');
    const edgeStats = computeEdges(db, viewportDays);
    console.log(`  ${edgeStats.edgesWritten} edges`);
    stepDone();

    // 6. Cluster
    step('cluster');
    const clusterStats = runClustering(db, viewportDays);
    console.log(`  ${clusterStats.clusterCount} clusters, modularity=${clusterStats.modularity.toFixed(4)}`);
    stepDone();

    // 7. Plan
    step('plan');
    const plan = generatePlan(db, { date, budgetFollows, budgetLikes, budgetComments });
    const { jsonPath, mdPath } = writePlanOutputs(plan);
    console.log(`  ${plan.seeds.length} seeds, cluster ${plan.focusCluster.clusterId}`);
    console.log(`  JSON: ${jsonPath}`);
    console.log(`  MD:   ${mdPath}`);
    stepDone();

    // 8. Email (if configured)
    if (cfg.planEmailTo && cfg.smtpHost) {
      step('email');
      try {
        await sendPlanEmail(date);
      } catch (err) {
        console.log(`  Email failed: ${(err as Error).message}`);
      }
      stepDone();
    } else {
      console.log('[skip] email — SMTP not configured\n');
    }

    // Record run
    const finishedAt = new Date();
    db.prepare(
      'INSERT OR REPLACE INTO runs (run_id, kind, started_at, finished_at, stats_json) VALUES (?, ?, ?, ?, ?)',
    ).run(
      `daily-${date}`,
      'daily',
      startedAt.toISOString(),
      finishedAt.toISOString(),
      JSON.stringify({
        ingestAccounts: sigStats.viewportAccounts,
        edges: edgeStats.edgesWritten,
        clusters: clusterStats.clusterCount,
        seeds: plan.seeds.length,
      }),
    );

    const elapsed = ((finishedAt.getTime() - startedAt.getTime()) / 1000).toFixed(1);
    console.log(`=== Daily pipeline complete in ${elapsed}s ===`);
  } catch (err) {
    console.error(`\nDaily pipeline failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}

let stepStart = 0;
function step(name: string): void {
  stepStart = Date.now();
  console.log(`[${name}]`);
}
function stepDone(): void {
  const ms = Date.now() - stepStart;
  console.log(`  done (${ms}ms)\n`);
}
