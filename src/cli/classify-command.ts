import { closeDb, getDb } from '../db/index.js';
import { runClassification } from '../classify/index.js';
import { allMigrations, runMigrations } from '../migrations/index.js';

interface ClassifyOpts {
  viewportDays: string;
  minConfidence: string;
  force: boolean;
}

export async function classifyCommand(opts: ClassifyOpts): Promise<void> {
  const viewportDays = Number.parseInt(opts.viewportDays, 10);
  const minConfidence = Number.parseFloat(opts.minConfidence);

  console.log(`classify: viewportDays=${viewportDays} minConfidence=${minConfidence} force=${opts.force}\n`);

  const db = getDb();

  try {
    runMigrations(db, allMigrations);

    const stats = await runClassification(db, {
      viewportDays,
      minConfidence,
      force: opts.force,
    });

    console.log('\n=== Classification Summary ===');
    console.log(`  Total accounts:    ${stats.total}`);
    console.log(`  Heuristic only:    ${stats.heuristicOnly}`);
    console.log(`  Gemini fallback:   ${stats.geminiFallback}`);
    console.log(`  Gemini cached:     ${stats.skippedCached}`);
    console.log(`  Gemini errors:     ${stats.geminiErrors}`);
  } catch (err) {
    console.error(`Classification failed: ${(err as Error).message}`);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}
