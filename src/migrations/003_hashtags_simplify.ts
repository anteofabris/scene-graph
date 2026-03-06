import type Database from 'better-sqlite3';

export const id = '003_hashtags_simplify';

export function up(db: Database.Database): void {
  db.exec(`
    -- Recreate hashtags table with simplified columns
    CREATE TABLE IF NOT EXISTS hashtags_new (
      name        TEXT PRIMARY KEY,
      hashtag_id  TEXT NOT NULL,
      first_seen  TEXT NOT NULL,
      last_used   TEXT
    );

    INSERT OR IGNORE INTO hashtags_new (name, hashtag_id, first_seen, last_used)
      SELECT tag, hashtag_id, first_registered_at, last_used_at FROM hashtags;

    DROP TABLE IF EXISTS hashtags;
    ALTER TABLE hashtags_new RENAME TO hashtags;

    DROP INDEX IF EXISTS idx_hashtags_active;
    DROP INDEX IF EXISTS idx_hashtags_id;

    CREATE INDEX IF NOT EXISTS idx_hashtags_hashtag_id ON hashtags(hashtag_id);
  `);
}
