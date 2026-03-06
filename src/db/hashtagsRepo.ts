import type Database from 'better-sqlite3';

export interface HashtagRow {
  name: string;
  hashtag_id: string;
  first_seen: string;
  last_used: string | null;
}

export function getAllHashtags(db: Database.Database): HashtagRow[] {
  return db.prepare('SELECT * FROM hashtags ORDER BY name').all() as HashtagRow[];
}

export function getHashtagByName(db: Database.Database, name: string): HashtagRow | undefined {
  return db.prepare('SELECT * FROM hashtags WHERE name = ?').get(name) as HashtagRow | undefined;
}

export function getHashtagsByNames(db: Database.Database, names: string[]): HashtagRow[] {
  if (names.length === 0) return [];
  const placeholders = names.map(() => '?').join(',');
  return db.prepare(`SELECT * FROM hashtags WHERE name IN (${placeholders})`).all(...names) as HashtagRow[];
}

export function upsertHashtag(
  db: Database.Database,
  name: string,
  hashtagId: string,
): { action: 'inserted' | 'updated' } {
  const existing = getHashtagByName(db, name);

  if (existing) {
    db.prepare('UPDATE hashtags SET hashtag_id = ? WHERE name = ?').run(hashtagId, name);
    return { action: 'updated' };
  }

  const now = new Date().toISOString();
  db.prepare('INSERT INTO hashtags (name, hashtag_id, first_seen) VALUES (?, ?, ?)').run(name, hashtagId, now);
  return { action: 'inserted' };
}

export function deleteHashtag(db: Database.Database, name: string): boolean {
  const result = db.prepare('DELETE FROM hashtags WHERE name = ?').run(name);
  return result.changes > 0;
}

export function touchLastUsed(db: Database.Database, names: string[]): void {
  if (names.length === 0) return;
  const now = new Date().toISOString();
  const placeholders = names.map(() => '?').join(',');
  db.prepare(`UPDATE hashtags SET last_used = ? WHERE name IN (${placeholders})`).run(now, ...names);
}

export function getHashtagStats(db: Database.Database): {
  total: number;
  recentlyUsed: HashtagRow[];
} {
  const total = (db.prepare('SELECT COUNT(*) as c FROM hashtags').get() as { c: number }).c;

  const recentlyUsed = db.prepare(
    'SELECT * FROM hashtags WHERE last_used IS NOT NULL ORDER BY last_used DESC LIMIT 10',
  ).all() as HashtagRow[];

  return { total, recentlyUsed };
}
