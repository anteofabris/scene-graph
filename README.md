# ig-scene-engine

CLI tool for Instagram scene analysis and manual engagement planning.

Uses **only** the official Instagram Graph API — no scraping, no browser automation.

## Setup

```bash
npm install
cp .env.example .env
# Fill in your credentials in .env
npm run build
npm run cli -- db:migrate
```

## Meta / Instagram Setup

1. Create a **Meta Developer App** at https://developers.facebook.com/
2. Add the **Instagram Graph API** product
3. Connect a **Facebook Page** linked to your **Instagram Business/Creator** account
4. Generate a **long-lived access token** (User Token → extend via `/oauth/access_token`)
5. Get your **IG User ID** via `GET /me/accounts` → page ID → `GET /{page-id}?fields=instagram_business_account`
6. Put both in `.env`:
   ```
   IG_ACCESS_TOKEN=EAA...
   IG_USER_ID=17841400...
   ```

Required permissions: `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement`.

## Hashtag Registry

The Instagram Graph API limits each account to **30 unique hashtag searches per rolling 7-day period**. To avoid exhausting this quota, ig-scene-engine stores hashtag IDs in a persistent registry. Once a hashtag is registered, daily ingestion uses the stored ID directly — no search call required.

### Bootstrap from CSV (recommended)

If you already know your hashtag IDs (e.g. from a previous `ig:smoke` run), import them from a CSV:

```bash
npm run cli -- db:migrate
npm run cli -- hashtags:import --file=./data/hashtags.csv
npm run cli -- hashtags:list
npm run cli -- ingest --topN=15 --recentN=25
```

CSV format (`data/hashtags.csv`):
```
tag,hashtag_id
artmusic,17843853402038377
psychedelicfunk,17843721906156789
```

### Register via API

Register a single hashtag (uses 1 search from your weekly budget):
```bash
npm run cli -- hashtags:register --tag=diyvenue
```

Bulk register from a text file (with a safety limit):
```bash
npm run cli -- hashtags:register-bulk --file=./config/hashtags.txt --limit=5
```

### Manage hashtags

```bash
npm run cli -- hashtags:list                        # show all registered hashtags
npm run cli -- hashtags:stats                       # registry statistics
npm run cli -- hashtags:deactivate --tag=oldtag     # exclude from default ingestion
npm run cli -- hashtags:activate --tag=oldtag       # re-include in default ingestion
```

### Ingest modes

```bash
# A) Default: ingest from all active hashtags in registry (no search calls)
npm run cli -- ingest --topN=15 --recentN=25

# B) Specific tags from registry (no search calls)
npm run cli -- ingest --tags=artmusic,psychedelicfunk --topN=15 --recentN=25

# C) Raw hashtag IDs (bypass registry entirely)
npm run cli -- ingest --hashtagIds=17843853402038377 --topN=15 --recentN=25

# D) Search, register, then ingest (uses search quota — be explicit)
npm run cli -- ingest --searchAndRegisterTags=newtag1,newtag2 --topN=15 --recentN=25
```

## Usage

```bash
# Show all commands
npm run cli -- --help

# Database
npm run cli -- db:migrate
npm run cli -- db:status

# Smoke-test API connectivity
npm run cli -- ig:smoke --tag=artmusic --topN=5 --recentN=5

# Step-by-step pipeline
npm run cli -- ingest --topN=15 --recentN=25
npm run cli -- classify --viewportDays=60 --minConfidence=0.7
npm run cli -- signals --viewportDays=60
npm run cli -- edges --viewportDays=60
npm run cli -- cluster --viewportDays=60
npm run cli -- clusters:report
npm run cli -- plan --date=today --budgetFollows=100 --budgetLikes=240 --budgetComments=50
npm run cli -- email --date=today

# Full daily pipeline (all steps in sequence)
npm run cli -- daily

# Daily with custom settings
npm run cli -- daily --refreshHashtags=10 --topN=5 --recentN=10 --budgetFollows=80
```

## Validation

```bash
# Check DB, env vars, and plan tolerance
npm run cli -- validate

# Also test Instagram API connectivity
npm run cli -- validate --checkIg
```

## First-Run Smoke Test

After setup, run through the full pipeline once to verify everything works:

```bash
# 1. Initialize the database
npm run cli -- db:migrate

# 2. Register a hashtag (uses 1 search from your weekly budget)
npm run cli -- hashtags:register --tag=artmusic

# 3. Ingest a small sample (uses stored hashtag ID — no search call)
npm run cli -- ingest --tags=artmusic --topN=5 --recentN=5

# 4. Classify discovered accounts
npm run cli -- classify

# 5. Generate signals
npm run cli -- signals

# 6. Compute similarity edges
npm run cli -- edges

# 7. Detect communities
npm run cli -- cluster

# 8. Generate today's engagement plan
npm run cli -- plan

# 9. (Optional) Email the plan — requires SMTP config in .env
npm run cli -- email
```

If any step fails, run `validate` to diagnose:
```bash
npm run cli -- validate --checkIg
```

## Daily Automation (Cron)

```bash
# Run daily at 9:00 AM
0 9 * * * cd /path/to/ig-scene-engine && node dist/cli/index.js daily >> logs/daily.log 2>&1

# Or with npm (less reliable in cron due to PATH)
0 9 * * * cd /path/to/ig-scene-engine && /usr/local/bin/npm run cli -- daily >> logs/daily.log 2>&1
```

The `daily` command has a built-in sleep window (02:00–08:00 local) — it will refuse to run during those hours unless `--ignoreSleepWindow` is passed.

## Architecture

- **cli/** — Command definitions (commander.js)
- **db/** — SQLite persistence layer (better-sqlite3)
- **instagram/** — Instagram Graph API client (fetch + retry + p-limit)
- **ingest/** — Hashtag media ingestion and account discovery
- **classify/** — Heuristic + Gemini account classification
- **signals/** — Signal extraction (hashtags, categories, domains, bio keywords)
- **edges/** — TF-IDF weighted similarity edges between accounts
- **cluster/** — Louvain community detection
- **planner/** — Daily engagement plan generation
- **email/** — SMTP email delivery
- **validate/** — Pre-flight checks (DB, env, API, NULL tolerance)

## Pipeline Flow

```
ingest → classify → signals → edges → cluster → plan → email
```

Each step can be run independently or all at once via `daily`.

## Constraints

- Only uses the official Instagram Graph API
- Never performs automated likes, follows, or comments
- Generates engagement plans for **manual** execution
- Gracefully handles missing fields from non-owned accounts
- Exponential backoff + jitter on 429 / 5xx responses

## Troubleshooting

### "IG_ACCESS_TOKEN is required"
Set `IG_ACCESS_TOKEN` and `IG_USER_ID` in your `.env` file. The token must be a long-lived token (valid for 60 days). Refresh it before it expires.

### "Hashtag not found"
The hashtag search endpoint is case-insensitive but requires an exact match. Make sure the hashtag exists and has public posts. Some very new or very obscure hashtags may not be indexed.

### Rate limits (HTTP 429)
The Graph API has rate limits per user token (~200 calls/hour for hashtag endpoints). The client retries with exponential backoff automatically. If you hit limits frequently, reduce `--topN` and `--recentN`, or increase the interval between runs.

### Partial data / NULL fields
The Instagram Graph API returns limited fields for media owned by other accounts. This is expected — the system stores NULLs and works around missing data. `owner_account_id` may be absent on some hashtag media responses; those items are skipped during ingestion.

### "No clusters found"
The pipeline must run in order: `ingest` → `classify` → `signals` → `edges` → `cluster` → `plan`. If any step is skipped, downstream steps will have no data. Use `daily` to run everything automatically.

### Email not sending
Verify `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` in `.env`. For Gmail, use an App Password (not your regular password) and set `SMTP_PORT=587`, `SMTP_SECURE=false`. The plan file must exist in `./output/` before sending.

### Token expiration
Long-lived tokens expire after 60 days. Refresh with:
```
GET https://graph.facebook.com/v21.0/oauth/access_token?grant_type=fb_exchange_token&client_id=APP_ID&client_secret=APP_SECRET&fb_exchange_token=CURRENT_TOKEN
```
