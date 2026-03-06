import { sendPlanEmail } from '../email/index.js';

interface EmailOpts {
  date: string;
}

export async function emailCommand(opts: EmailOpts): Promise<void> {
  const date = opts.date === 'today'
    ? new Date().toISOString().split('T')[0]
    : opts.date;

  console.log(`email: sending plan for ${date}\n`);

  try {
    await sendPlanEmail(date);
    console.log('\nEmail delivered successfully.');
  } catch (err) {
    console.error(`Email failed: ${(err as Error).message}`);
    process.exitCode = 1;
  }
}
