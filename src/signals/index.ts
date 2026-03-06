import type Database from 'better-sqlite3';

export interface SignalStats {
  viewportAccounts: number;
  hashtag: number;
  category: number;
  domain: number;
  bio_kw: number;
}

export function generateSignals(
  db: Database.Database,
  viewportDays: number,
): SignalStats {
  const now = new Date().toISOString();
  const cutoff = new Date(Date.now() - viewportDays * 86_400_000).toISOString();

  const viewportAccounts = (
    db.prepare('SELECT COUNT(*) as cnt FROM accounts WHERE last_seen >= ?').get(cutoff) as { cnt: number }
  ).cnt;

  const upsert = db.prepare(`
    INSERT INTO account_signals (account_id, signal_type, signal_value, weight, last_seen)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(account_id, signal_type, signal_value)
    DO UPDATE SET weight = excluded.weight, last_seen = excluded.last_seen
  `);

  const stats: SignalStats = {
    viewportAccounts,
    hashtag: 0,
    category: 0,
    domain: 0,
    bio_kw: 0,
  };

  const batch = db.transaction(() => {
    // 1. Hashtag signals: each account gets a signal for every hashtag they appeared in
    const hashtagRows = db.prepare(`
      SELECT DISTINCT m.owner_account_id, m.hashtag
      FROM media m
      JOIN accounts a ON a.id = m.owner_account_id
      WHERE a.last_seen >= ?
    `).all(cutoff) as Array<{ owner_account_id: string; hashtag: string }>;

    for (const row of hashtagRows) {
      upsert.run(row.owner_account_id, 'hashtag', row.hashtag, 1.0, now);
      stats.hashtag++;
    }

    // 2. Category signals: latest classification per account (prefer gemini over heuristic)
    const classRows = db.prepare(`
      SELECT c.account_id, c.category, c.evidence_json, c.model
      FROM classifications c
      JOIN accounts a ON a.id = c.account_id
      INNER JOIN (
        SELECT account_id, MAX(
          CASE WHEN model = 'gemini' THEN 1 ELSE 0 END * 1000000 +
          CAST(strftime('%s', classified_at) AS INTEGER)
        ) as priority
        FROM classifications
        GROUP BY account_id
      ) best ON c.account_id = best.account_id
        AND (CASE WHEN c.model = 'gemini' THEN 1 ELSE 0 END * 1000000 +
             CAST(strftime('%s', c.classified_at) AS INTEGER)) = best.priority
      WHERE a.last_seen >= ?
    `).all(cutoff) as Array<{
      account_id: string;
      category: string;
      evidence_json: string;
      model: string;
    }>;

    for (const row of classRows) {
      // Category signal
      upsert.run(row.account_id, 'category', row.category, 2.0, now);
      stats.category++;

      // 4. Bio keyword signals from heuristic evidence
      if (row.model === 'heuristic') {
        extractBioKeywords(row.evidence_json, row.account_id);
      }
    }

    // Also scan heuristic rows for bio_kw even if gemini was the "best" —
    // the heuristic evidence is still useful
    const heuristicRows = db.prepare(`
      SELECT c.account_id, c.evidence_json
      FROM classifications c
      JOIN accounts a ON a.id = c.account_id
      WHERE c.model = 'heuristic' AND a.last_seen >= ?
      AND c.account_id NOT IN (
        SELECT account_id FROM classifications WHERE model = 'heuristic'
        AND account_id IN (SELECT account_id FROM classifications WHERE model = 'gemini')
        EXCEPT
        SELECT account_id FROM classifications WHERE model = 'gemini'
      )
    `).all(cutoff) as Array<{ account_id: string; evidence_json: string }>;

    // Dedupe: track which accounts already got bio_kw from the classRows loop
    const bioKwSeen = new Set(
      classRows.filter((r) => r.model === 'heuristic').map((r) => r.account_id),
    );

    for (const row of heuristicRows) {
      if (!bioKwSeen.has(row.account_id)) {
        extractBioKeywords(row.evidence_json, row.account_id);
      }
    }

    function extractBioKeywords(evidenceJson: string, accountId: string): void {
      try {
        const evidence = JSON.parse(evidenceJson) as {
          matched_keywords?: string[];
        };
        if (evidence.matched_keywords) {
          for (const kw of evidence.matched_keywords) {
            upsert.run(accountId, 'bio_kw', kw, 1.2, now);
            stats.bio_kw++;
          }
        }
      } catch {
        // malformed evidence_json — skip
      }
    }

    // 3. Domain signals: extract domain from accounts.website
    const domainRows = db.prepare(`
      SELECT id, website FROM accounts WHERE last_seen >= ? AND website IS NOT NULL AND website != ''
    `).all(cutoff) as Array<{ id: string; website: string }>;

    for (const row of domainRows) {
      const domain = extractDomain(row.website);
      if (domain) {
        upsert.run(row.id, 'domain', domain, 1.5, now);
        stats.domain++;
      }
    }
  });

  batch();
  return stats;
}

function extractDomain(website: string): string | null {
  try {
    return new URL(website.startsWith('http') ? website : `https://${website}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}
