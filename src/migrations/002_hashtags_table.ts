import type Database from 'better-sqlite3';

export const id = '002_hashtags_table';

export function up(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hashtags (
      tag                 TEXT PRIMARY KEY,
      hashtag_id          TEXT NOT NULL,
      source              TEXT NOT NULL,  -- csv_import | api_search | manual
      is_active           INTEGER NOT NULL DEFAULT 1,
      first_registered_at TEXT NOT NULL,
      last_used_at        TEXT,
      notes               TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_hashtags_active ON hashtags(is_active);
    CREATE INDEX IF NOT EXISTS idx_hashtags_id ON hashtags(hashtag_id);
  `);
}
