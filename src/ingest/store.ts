import type Database from 'better-sqlite3';
import type { HashtagMedia } from '../instagram/types.js';

export interface IngestStats {
  mediaNew: number;
  mediaExisting: number;
  accountsNew: number;
  accountsUpdated: number;
  sourcesInserted: number;
}

export function batchUpsertFromHashtag(
  db: Database.Database,
  hashtag: string,
  feedType: 'top' | 'recent',
  items: HashtagMedia[],
  now: string,
): IngestStats {
  const stats: IngestStats = {
    mediaNew: 0,
    mediaExisting: 0,
    accountsNew: 0,
    accountsUpdated: 0,
    sourcesInserted: 0,
  };

  const sourceType = feedType === 'top' ? 'hashtag_top' : 'hashtag_recent';

  // Filter out items without an owner — we can't insert media without owner_account_id (FK)
  const usable = items.filter((m) => m.owner_account_id !== null);
  const skipped = items.length - usable.length;
  if (skipped > 0) {
    console.log(`    Skipped ${skipped} media items with no owner_account_id`);
  }

  const insertAccount = db.prepare(`
    INSERT INTO accounts (id, username, name, followers, bio, website, business_category, first_seen, last_seen)
    VALUES (?, ?, NULL, NULL, NULL, NULL, NULL, ?, ?)
    ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen
  `);

  const checkAccount = db.prepare(`SELECT id FROM accounts WHERE id = ?`);

  const insertMedia = db.prepare(`
    INSERT INTO media (media_id, hashtag, feed_type, owner_account_id, timestamp, permalink, caption, collected_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(media_id) DO NOTHING
  `);

  const insertSource = db.prepare(`
    INSERT INTO sources (account_id, source_type, hashtag, collected_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id, source_type, hashtag, collected_at) DO NOTHING
  `);

  const batch = db.transaction(() => {
    // Dedupe accounts within this batch
    const seenAccounts = new Set<string>();

    for (const item of usable) {
      const ownerId = item.owner_account_id as string;

      // Upsert account
      if (!seenAccounts.has(ownerId)) {
        seenAccounts.add(ownerId);
        const existing = checkAccount.get(ownerId);
        // Use owner_account_id as placeholder username when we don't have username
        insertAccount.run(ownerId, ownerId, now, now);
        if (existing) {
          stats.accountsUpdated++;
        } else {
          stats.accountsNew++;
        }
      }

      // Upsert media
      const result = insertMedia.run(
        item.media_id,
        hashtag,
        feedType,
        ownerId,
        item.timestamp,
        item.permalink,
        item.caption,
        now,
      );
      if (result.changes > 0) {
        stats.mediaNew++;
      } else {
        stats.mediaExisting++;
      }

      // Insert source
      const srcResult = insertSource.run(ownerId, sourceType, hashtag, now);
      if (srcResult.changes > 0) {
        stats.sourcesInserted++;
      }
    }
  });

  batch();
  return stats;
}
