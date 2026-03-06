import type Database from 'better-sqlite3';

export const id = '001_initial_schema';

export function up(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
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

    CREATE TABLE IF NOT EXISTS media (
      media_id          TEXT PRIMARY KEY,
      hashtag           TEXT NOT NULL,
      feed_type         TEXT NOT NULL,  -- top|recent
      owner_account_id  TEXT NOT NULL,
      timestamp         TEXT,
      permalink         TEXT,
      caption           TEXT,
      collected_at      TEXT NOT NULL,
      FOREIGN KEY (owner_account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS sources (
      account_id    TEXT NOT NULL,
      source_type   TEXT NOT NULL,  -- hashtag_top|hashtag_recent
      hashtag       TEXT NOT NULL,
      collected_at  TEXT NOT NULL,
      PRIMARY KEY (account_id, source_type, hashtag, collected_at),
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS classifications (
      account_id    TEXT NOT NULL,
      category      TEXT NOT NULL,  -- band|label|venue|festival|visual_aesthetic|other
      confidence    REAL NOT NULL,
      evidence_json TEXT NOT NULL,
      model         TEXT NOT NULL,  -- heuristic|gemini
      classified_at TEXT NOT NULL,
      PRIMARY KEY (account_id, model, classified_at),
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS account_signals (
      account_id    TEXT NOT NULL,
      signal_type   TEXT NOT NULL,  -- hashtag|category|domain|bio_kw
      signal_value  TEXT NOT NULL,
      weight        REAL NOT NULL,
      last_seen     TEXT NOT NULL,
      PRIMARY KEY (account_id, signal_type, signal_value),
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS account_edges (
      account_id_a  TEXT NOT NULL,
      account_id_b  TEXT NOT NULL,
      weight        REAL NOT NULL,
      evidence_json TEXT NOT NULL,
      computed_at   TEXT NOT NULL,
      PRIMARY KEY (account_id_a, account_id_b),
      FOREIGN KEY (account_id_a) REFERENCES accounts(id),
      FOREIGN KEY (account_id_b) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS clusters (
      cluster_run_id TEXT PRIMARY KEY,
      algorithm      TEXT NOT NULL,  -- louvain
      params_json    TEXT NOT NULL,
      started_at     TEXT NOT NULL,
      finished_at    TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cluster_membership (
      cluster_run_id TEXT NOT NULL,
      cluster_id     TEXT NOT NULL,
      account_id     TEXT NOT NULL,
      PRIMARY KEY (cluster_run_id, cluster_id, account_id),
      FOREIGN KEY (cluster_run_id) REFERENCES clusters(cluster_run_id),
      FOREIGN KEY (account_id) REFERENCES accounts(id)
    );

    CREATE TABLE IF NOT EXISTS runs (
      run_id      TEXT PRIMARY KEY,
      kind        TEXT NOT NULL,  -- ingest|signals|edges|cluster|plan|daily
      started_at  TEXT NOT NULL,
      finished_at TEXT,
      stats_json  TEXT
    );

    -- Indexes
    CREATE INDEX IF NOT EXISTS idx_account_signals_type_value
      ON account_signals(signal_type, signal_value);

    CREATE INDEX IF NOT EXISTS idx_media_hashtag_feed
      ON media(hashtag, feed_type);

    CREATE INDEX IF NOT EXISTS idx_sources_hashtag
      ON sources(hashtag);

    CREATE INDEX IF NOT EXISTS idx_account_edges_weight
      ON account_edges(weight);

    CREATE INDEX IF NOT EXISTS idx_cluster_membership_run_cluster
      ON cluster_membership(cluster_run_id, cluster_id);
  `);
}
