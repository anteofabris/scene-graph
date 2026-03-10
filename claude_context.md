# ig-scene-engine — Context for Claude

## What This Project Is

A CLI tool that analyzes the Instagram "scene" around a set of hashtags and generates daily manual engagement plans. It discovers accounts through hashtag media, classifies them by category, finds communities via graph clustering, and outputs a prioritized list of accounts to engage with — all without automating any Instagram actions.

**Hard constraints:**
- Only uses the official Instagram Graph API (no scraping, no Puppeteer)
- Never performs automated likes, follows, or comments
- Generates plans for **manual** execution only

## Tech Stack

- Node.js + TypeScript (ES2022, ESM modules via `"module": "Node16"`)
- SQLite via better-sqlite3 (WAL mode, foreign keys)
- commander.js for CLI
- p-limit for API concurrency control
- nodemailer for SMTP email delivery
- biome for lint/format
- No test framework currently

## Pipeline

```
hashtags:register → ingest → classify → signals → edges → cluster → plan → email
```

Each step can be run independently or all at once via `daily`.

## Database Schema (10 tables)

| Table | Purpose |
|-------|---------|
| `accounts` | Instagram accounts discovered through hashtag media. Columns: id, username, name, followers, bio, website, business_category, first_seen, last_seen |
| `media` | Media items collected from hashtag feeds. FK to accounts via owner_account_id (NOT NULL) |
| `sources` | Tracks which hashtag/feed_type an account was discovered through |
| `classifications` | Category assignments (band/label/venue/festival/visual_aesthetic/other) with model (heuristic/gemini) and confidence |
| `account_signals` | Extracted features per account: hashtag, category, domain, bio_kw signal types with weights |
| `account_edges` | Similarity edges between account pairs, TF-IDF weighted, with evidence_json |
| `clusters` | Louvain community detection runs (cluster_run_id PK) |
| `cluster_membership` | Maps accounts to clusters for a given run |
| `runs` | Tracks pipeline run metadata (ingest, daily, etc.) |
| `hashtags` | Persistent hashtag registry. Columns: name (PK), hashtag_id, first_seen, last_used |

Migrations: `001_initial_schema`, `002_hashtags_table`, `003_hashtags_simplify`

## Key Source Files

### Config & DB
- `src/config.ts` — loads env vars into typed `Config` object
- `src/db/index.ts` — singleton DB connection (getDb/closeDb)
- `src/db/hashtagsRepo.ts` — hashtag registry CRUD (getAllHashtags, upsertHashtag, deleteHashtag, touchLastUsed, etc.)

### Instagram API Client
- `src/instagram/client.ts` — `IgClient` class with searchHashtagId(), getHashtagTopMedia(), getHashtagRecentMedia(). Uses p-limit concurrency (default 2)
- `src/instagram/http.ts` — `fetchWithRetry()` with exponential backoff + jitter (5 retries, 1s base, 60s max) on 429/5xx. `IgApiError` class
- `src/instagram/types.ts` — `RawHashtagMedia`, `HashtagMedia`, `GraphApiResponse<T>` types

### Ingestion
- `src/ingest/index.ts` — `runIngest()` and `resolveIngestSources()`. Supports 4 modes: (A) all registered hashtags, (B) specific tags from registry, (C) raw hashtag IDs, (D) search-and-register then ingest
- `src/ingest/store.ts` — `batchUpsertFromHashtag()` — transactional batch upsert of accounts, media, sources
- `src/ingest/hashtags.ts` — legacy `resolveHashtags()` from config/hashtags.txt (still exists but daily/ingest now use the DB registry)

### Classification
- `src/classify/heuristic.ts` — keyword-based classification with confidence curve `1 - e^(-0.35 * score)`
- `src/classify/gemini.ts` — Gemini 2.0 Flash fallback for low-confidence accounts
- `src/classify/keywords.ts` — `KEYWORD_RULES` for 5 categories (band, label, venue, festival, visual_aesthetic)
- `src/classify/index.ts` — orchestrator: heuristic first, Gemini fallback if below minConfidence

### Signal → Edge → Cluster Pipeline
- `src/signals/index.ts` — extracts 4 signal types per account: hashtag (weight 1.0), category (2.0), domain (1.5), bio_kw (1.2)
- `src/edges/index.ts` — TF-IDF weighted edges: `weight * log(N/df)` with df thresholds per signal type. Viewport filtering by confidence, followers, category
- `src/cluster/louvain.ts` — self-implemented Louvain (Phase 1: local moves, Phase 2: graph contraction). Uses plain number[] arrays
- `src/cluster/index.ts` — orchestrator + `buildClusterReport()` for cluster summaries (category mix, top hashtags, hubs)

### Plan Generation
- `src/planner/index.ts` — `generatePlan()`: picks focus cluster (size * avgDegree), selects 10-20 seeds scored by hub degree + category preference + follower sweet spot (1k-8k)
- `src/planner/templates.ts` — 10 comment templates, 8 decision rules, 3 action tiers (light 70% / medium 20% / heavy 10%)
- `src/planner/render.ts` — writes JSON + Markdown to `./output/daily_plan_YYYY-MM-DD.{json,md}`

### Email
- `src/email/index.ts` — reads MD plan, converts to HTML, sends via nodemailer SMTP

### Validation
- `src/validate/index.ts` — checks: DB writable, env vars present, optional IG API connectivity, plan tolerates NULL account fields

### CLI Commands (src/cli/)
- `index.ts` — commander program with all commands registered
- `daily-command.ts` — full pipeline orchestrator with sleep window (02:00-08:00)
- `hashtag-commands.ts` — import, register, register-bulk, list, remove, stats
- `ingest-command.ts` — 4-mode ingest with dry-run
- Plus: db-commands, ig-commands, classify-command, signals-command, edges-command, cluster-commands, plan-command, email-command, stats-command, validate-command

## Hashtag Registry

The Instagram Graph API limits each account to **30 unique hashtag searches per rolling 7-day period**. The hashtag registry stores known hashtag IDs so daily ingestion uses stored IDs directly — no search call needed.

```bash
# Import known IDs from CSV
npm run cli -- hashtags:import --file=./data/hashtags.csv

# Register via API (uses 1 search from weekly budget)
npm run cli -- hashtags:register --tag=artmusic

# Bulk register with safety limit
npm run cli -- hashtags:register-bulk --file=./config/hashtags.txt --limit=5
```

CSV format (`data/hashtags.csv`):
```
name,hashtag_id
artmusic,17843853402038377
```

## Known Issue: owner_account_id

The Instagram Graph API **does not return owner information on hashtag media endpoints**. The `owner` field is only available when querying media you own. This means `parseMediaItem()` in `src/instagram/client.ts` always gets `null` for `owner_account_id`, and `batchUpsertFromHashtag()` in `src/ingest/store.ts` skips all items (because `media.owner_account_id` has a NOT NULL FK constraint).

**Current state:** A debug log was added to `client.ts` to print the first raw API response item. The decision on how to fix this is pending. Options discussed:
1. Store media without an owner (requires removing FK constraint)
2. Make owner_account_id nullable (smallest change)
3. Extract signals from captions directly without needing owner accounts

This is the most critical blocker — ingestion currently produces 0 usable media items.

## Environment Variables (.env)

```
IG_ACCESS_TOKEN=...          # Required for ingest (long-lived user token, 60-day expiry)
IG_USER_ID=...               # Required for ingest
IG_API_VERSION=v21.0         # Optional (default v21.0)
GEMINI_API_KEY=...           # Optional (enables AI classification fallback)
GEMINI_MODEL=gemini-2.0-flash
GEMINI_CACHE_DAYS=30
PLAN_EMAIL_TO=...            # Optional (enables email delivery)
PLAN_EMAIL_FROM=...
SMTP_HOST=...
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
SMTP_SECURE=false
DB_PATH=./data/scene_engine.sqlite
```

## Quick Reference Commands

```bash
npm run build                                    # Compile TypeScript
npm run cli -- db:migrate                        # Run migrations
npm run cli -- db:status                         # Show migration + table row counts
npm run cli -- validate                          # Pre-flight checks
npm run cli -- hashtags:list                     # Show registered hashtags
npm run cli -- ingest --topN=15 --recentN=25     # Ingest from registry
npm run cli -- daily --ignoreSleepWindow         # Full pipeline
npm run cli -- --help                            # All commands
```
