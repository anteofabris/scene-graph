import { closeDb, getDb } from '../db/index.js';
import { allMigrations, runMigrations } from '../migrations/index.js';
import { generatePlan } from '../planner/index.js';
import { writePlanOutputs } from '../planner/render.js';

interface PlanOpts {
  date: string;
  budgetFollows: string;
  budgetLikes: string;
  budgetComments: string;
}

export function planCommand(opts: PlanOpts): void {
  const date = opts.date === 'today'
    ? new Date().toISOString().split('T')[0]
    : opts.date;

  const budgetFollows = Number.parseInt(opts.budgetFollows, 10);
  const budgetLikes = Number.parseInt(opts.budgetLikes, 10);
  const budgetComments = Number.parseInt(opts.budgetComments, 10);

  console.log(`plan: date=${date} follows=${budgetFollows} likes=${budgetLikes} comments=${budgetComments}\n`);

  const db = getDb();

  try {
    runMigrations(db, allMigrations);

    const plan = generatePlan(db, { date, budgetFollows, budgetLikes, budgetComments });

    const { jsonPath, mdPath } = writePlanOutputs(plan);

    console.log('\n=== Plan Generated ===');
    console.log(`  Date:         ${plan.date}`);
    console.log(`  Focus:        cluster ${plan.focusCluster.clusterId} (${plan.focusCluster.size} members)`);
    console.log(`  Seeds:        ${plan.seeds.length} accounts to mine`);
    console.log(`  Budget:       ${plan.budget.totalFollows} follows, ${plan.budget.totalLikes} likes, ${plan.budget.totalComments} comments`);
    console.log(`  Breakdown:    ${plan.budget.light} light + ${plan.budget.medium} medium + ${plan.budget.heavy} heavy`);
    console.log('');
    console.log(`  JSON: ${jsonPath}`);
    console.log(`  MD:   ${mdPath}`);
  } catch (err) {
    console.error(`Plan generation failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}
