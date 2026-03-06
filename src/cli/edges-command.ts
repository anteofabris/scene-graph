import { closeDb, getDb } from '../db/index.js';
import { computeEdges } from '../edges/index.js';
import { allMigrations, runMigrations } from '../migrations/index.js';

interface EdgesOpts {
  viewportDays: string;
}

export function edgesCommand(opts: EdgesOpts): void {
  const viewportDays = Number.parseInt(opts.viewportDays, 10);

  console.log(`edges: viewportDays=${viewportDays}\n`);

  const db = getDb();

  try {
    runMigrations(db, allMigrations);

    const stats = computeEdges(db, viewportDays);

    console.log('\n=== Edge Computation Summary ===');
    console.log(`  Viewport accounts:    ${stats.viewportAccounts}`);
    console.log(`  Signal groups used:   ${stats.signalGroups}`);
    console.log(`  Signal groups pruned: ${stats.signalGroupsSkipped}`);
    console.log(`  Pairs considered:     ${stats.pairsConsidered}`);
    console.log(`  Edges written:        ${stats.edgesWritten}`);
  } catch (err) {
    console.error(`Edge computation failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}
