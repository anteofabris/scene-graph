import { writeFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import Database from 'better-sqlite3';
import { loadConfig } from '../config.js';
import { generatePlan } from '../planner/index.js';

export interface ValidateOptions {
  checkIg: boolean;
}

interface CheckResult {
  name: string;
  ok: boolean;
  message: string;
}

export async function runValidation(opts: ValidateOptions): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const cfg = loadConfig();

  // 1. DB writable
  results.push(checkDbWritable(cfg.dbPath));

  // 2. Required env vars
  results.push(...checkEnvVars(cfg));

  // 3. IG API connectivity (optional)
  if (opts.checkIg) {
    results.push(await checkIgConnectivity(cfg.igAccessToken, cfg.igUserId, cfg.igApiVersion));
  }

  // 4. Plan tolerates NULL account fields
  results.push(checkPlanWithNulls());

  return results;
}

function checkDbWritable(dbPath: string): CheckResult {
  const name = 'db-writable';
  try {
    const dir = dirname(dbPath);
    mkdirSync(dir, { recursive: true });
    const probe = join(dir, '.validate_probe');
    writeFileSync(probe, 'ok');
    unlinkSync(probe);
    return { name, ok: true, message: `DB directory writable: ${dir}` };
  } catch (err) {
    return { name, ok: false, message: `Cannot write to DB directory: ${(err as Error).message}` };
  }
}

function checkEnvVars(cfg: ReturnType<typeof loadConfig>): CheckResult[] {
  const results: CheckResult[] = [];

  if (cfg.igAccessToken) {
    results.push({ name: 'env-ig-token', ok: true, message: 'IG_ACCESS_TOKEN is set' });
  } else {
    results.push({
      name: 'env-ig-token',
      ok: false,
      message: 'IG_ACCESS_TOKEN is missing (required for ingest)',
    });
  }

  if (cfg.igUserId) {
    results.push({ name: 'env-ig-user', ok: true, message: 'IG_USER_ID is set' });
  } else {
    results.push({
      name: 'env-ig-user',
      ok: false,
      message: 'IG_USER_ID is missing (required for ingest)',
    });
  }

  if (cfg.geminiApiKey) {
    results.push({ name: 'env-gemini', ok: true, message: 'GEMINI_API_KEY is set' });
  } else {
    results.push({
      name: 'env-gemini',
      ok: true,
      message: 'GEMINI_API_KEY not set (optional — heuristic-only mode)',
    });
  }

  if (cfg.smtpHost && cfg.planEmailTo) {
    results.push({ name: 'env-smtp', ok: true, message: 'SMTP configured for email delivery' });
  } else {
    results.push({
      name: 'env-smtp',
      ok: true,
      message: 'SMTP not configured (optional — email step will be skipped)',
    });
  }

  return results;
}

async function checkIgConnectivity(
  token: string,
  userId: string,
  apiVersion: string,
): Promise<CheckResult> {
  const name = 'ig-connectivity';

  if (!token || !userId) {
    return { name, ok: false, message: 'Cannot test IG connectivity — credentials missing' };
  }

  try {
    const url =
      `https://graph.facebook.com/${apiVersion}/me` +
      `?fields=id,name` +
      `&access_token=${token}`;
    const res = await fetch(url);
    if (!res.ok) {
      const body = await res.text();
      return { name, ok: false, message: `IG API returned ${res.status}: ${body.slice(0, 200)}` };
    }
    const data = (await res.json()) as { id?: string; name?: string };
    return { name, ok: true, message: `IG API reachable (user: ${data.name ?? data.id ?? 'unknown'})` };
  } catch (err) {
    return { name, ok: false, message: `IG API unreachable: ${(err as Error).message}` };
  }
}

function checkPlanWithNulls(): CheckResult {
  const name = 'plan-null-tolerance';
  let testDb: Database.Database | null = null;

  try {
    testDb = new Database(':memory:');
    testDb.pragma('foreign_keys = ON');

    testDb.exec(`
      CREATE TABLE accounts (
        id                TEXT PRIMARY KEY,
        username          TEXT NOT NULL,
        name              TEXT,
        followers         INTEGER,
        bio               TEXT,
        website           TEXT,
        business_category TEXT,
        last_seen         TEXT NOT NULL,
        first_seen        TEXT NOT NULL
      );
      CREATE TABLE classifications (
        account_id    TEXT NOT NULL,
        category      TEXT NOT NULL,
        confidence    REAL NOT NULL,
        evidence_json TEXT NOT NULL,
        model         TEXT NOT NULL,
        classified_at TEXT NOT NULL,
        PRIMARY KEY (account_id, model, classified_at)
      );
      CREATE TABLE account_signals (
        account_id   TEXT NOT NULL,
        signal_type  TEXT NOT NULL,
        signal_value TEXT NOT NULL,
        weight       REAL NOT NULL,
        last_seen    TEXT NOT NULL,
        PRIMARY KEY (account_id, signal_type, signal_value)
      );
      CREATE TABLE account_edges (
        account_id_a  TEXT NOT NULL,
        account_id_b  TEXT NOT NULL,
        weight        REAL NOT NULL,
        evidence_json TEXT NOT NULL,
        computed_at   TEXT NOT NULL,
        PRIMARY KEY (account_id_a, account_id_b)
      );
      CREATE TABLE clusters (
        cluster_run_id TEXT PRIMARY KEY,
        algorithm      TEXT NOT NULL,
        params_json    TEXT NOT NULL,
        started_at     TEXT NOT NULL,
        finished_at    TEXT NOT NULL
      );
      CREATE TABLE cluster_membership (
        cluster_run_id TEXT NOT NULL,
        cluster_id     TEXT NOT NULL,
        account_id     TEXT NOT NULL,
        PRIMARY KEY (cluster_run_id, cluster_id, account_id)
      );
    `);

    const now = new Date().toISOString();
    const insAcct = testDb.prepare(
      'INSERT INTO accounts (id, username, name, followers, bio, website, business_category, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    // Mix of NULL and non-NULL fields
    insAcct.run('a1', 'user_one', null, null, null, null, null, now, now);
    insAcct.run('a2', 'user_two', 'User Two', 5000, 'some bio', null, null, now, now);
    insAcct.run('a3', 'user_three', null, null, null, null, 'Musician/Band', now, now);
    insAcct.run('a4', 'user_four', null, 2000, null, 'http://example.com', null, now, now);

    const insCls = testDb.prepare(
      'INSERT INTO classifications (account_id, category, confidence, evidence_json, model, classified_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insCls.run('a1', 'band', 0.8, '{}', 'heuristic', now);
    insCls.run('a2', 'venue', 0.9, '{}', 'heuristic', now);
    insCls.run('a3', 'label', 0.75, '{}', 'heuristic', now);
    insCls.run('a4', 'visual_aesthetic', 0.85, '{}', 'heuristic', now);

    const insEdge = testDb.prepare(
      'INSERT INTO account_edges (account_id_a, account_id_b, weight, evidence_json, computed_at) VALUES (?, ?, ?, ?, ?)',
    );
    insEdge.run('a1', 'a2', 0.5, '[]', now);
    insEdge.run('a1', 'a3', 0.4, '[]', now);
    insEdge.run('a2', 'a4', 0.6, '[]', now);
    insEdge.run('a3', 'a4', 0.3, '[]', now);

    const runId = 'validate-test';
    testDb.prepare(
      'INSERT INTO clusters (cluster_run_id, algorithm, params_json, started_at, finished_at) VALUES (?, ?, ?, ?, ?)',
    ).run(runId, 'louvain', '{}', now, now);
    const insMem = testDb.prepare(
      'INSERT INTO cluster_membership (cluster_run_id, cluster_id, account_id) VALUES (?, ?, ?)',
    );
    insMem.run(runId, 'c1', 'a1');
    insMem.run(runId, 'c1', 'a2');
    insMem.run(runId, 'c1', 'a3');
    insMem.run(runId, 'c1', 'a4');

    // Suppress planner console output during validation
    const origLog = console.log;
    console.log = () => {};
    let plan: ReturnType<typeof generatePlan>;
    try {
    plan = generatePlan(testDb, {
      date: '2099-01-01',
      budgetFollows: 50,
      budgetLikes: 100,
      budgetComments: 20,
    });
    } finally {
      console.log = origLog;
    }

    if (plan.seeds.length > 0) {
      return { name, ok: true, message: `Plan OK with NULL fields (${plan.seeds.length} seeds)` };
    }
    return { name, ok: false, message: 'Plan generated but produced 0 seeds' };
  } catch (err) {
    return { name, ok: false, message: `Plan fails with NULL fields: ${(err as Error).message}` };
  } finally {
    testDb?.close();
  }
}
