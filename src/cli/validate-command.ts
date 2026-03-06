import { runValidation } from '../validate/index.js';

interface ValidateOpts {
  checkIg: boolean;
}

export async function validateCommand(opts: ValidateOpts): Promise<void> {
  console.log('Running validation checks...\n');

  const results = await runValidation({ checkIg: opts.checkIg });

  let failures = 0;
  for (const r of results) {
    const icon = r.ok ? 'PASS' : 'FAIL';
    console.log(`  [${icon}] ${r.name}: ${r.message}`);
    if (!r.ok) failures++;
  }

  console.log(`\n${results.length} checks, ${results.length - failures} passed, ${failures} failed`);

  if (failures > 0) {
    process.exitCode = 1;
  }
}
