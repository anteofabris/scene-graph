import { IgClient, IgApiError } from '../instagram/index.js';

interface SmokeOpts {
  tag: string;
  topN: string;
  recentN: string;
}

export async function igSmokeCommand(opts: SmokeOpts): Promise<void> {
  const topN = Number.parseInt(opts.topN, 10);
  const recentN = Number.parseInt(opts.recentN, 10);

  console.log(`ig:smoke — tag=#${opts.tag}  topN=${topN}  recentN=${recentN}\n`);

  let client: IgClient;
  try {
    client = new IgClient();
  } catch (err) {
    console.error(`Config error: ${(err as Error).message}`);
    console.error('Set IG_ACCESS_TOKEN and IG_USER_ID in .env');
    process.exitCode = 1;
    return;
  }

  try {
    // 1. Search hashtag
    console.log(`Searching hashtag: ${opts.tag}...`);
    const hashtagId = await client.searchHashtagId(opts.tag);
    console.log(`  hashtag_id = ${hashtagId}\n`);

    // 2. Top media
    console.log(`Fetching top media (limit ${topN})...`);
    const top = await client.getHashtagTopMedia(hashtagId, topN);
    console.log(`  Retrieved ${top.length} top media items`);
    for (const m of top) {
      console.log(`    ${m.media_id}  owner=${m.owner_account_id ?? '?'}  ts=${m.timestamp ?? '?'}`);
    }

    // 3. Recent media
    console.log(`\nFetching recent media (limit ${recentN})...`);
    const recent = await client.getHashtagRecentMedia(hashtagId, recentN);
    console.log(`  Retrieved ${recent.length} recent media items`);
    for (const m of recent) {
      console.log(`    ${m.media_id}  owner=${m.owner_account_id ?? '?'}  ts=${m.timestamp ?? '?'}`);
    }

    console.log('\nSmoke test passed.');
  } catch (err) {
    if (err instanceof IgApiError) {
      console.error(`\nAPI Error [${err.code}]: ${err.message}`);
      if (err.fbtraceId) console.error(`  fbtrace_id: ${err.fbtraceId}`);
    } else {
      console.error(`\nError: ${(err as Error).message}`);
    }
    process.exitCode = 1;
  }
}
