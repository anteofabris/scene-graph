import pLimit from 'p-limit';
import { loadConfig } from '../config.js';
import { fetchWithRetry } from './http.js';
import type { HashtagMedia, HashtagSearchResult, RawHashtagMedia } from './types.js';

const DEFAULT_API_VERSION = 'v21.0';
const DEFAULT_CONCURRENCY = 2;

export interface IgClientOptions {
  accessToken?: string;
  userId?: string;
  apiVersion?: string;
  concurrency?: number;
}

export class IgClient {
  private readonly token: string;
  private readonly userId: string;
  private readonly baseUrl: string;
  private readonly limit: ReturnType<typeof pLimit>;

  constructor(opts?: IgClientOptions) {
    const cfg = loadConfig();
    this.token = opts?.accessToken || cfg.igAccessToken;
    this.userId = opts?.userId || cfg.igUserId;
    const version = opts?.apiVersion || cfg.igApiVersion;
    this.baseUrl = `https://graph.facebook.com/${version}`;
    this.limit = pLimit(opts?.concurrency ?? DEFAULT_CONCURRENCY);

    if (!this.token) throw new Error('IG_ACCESS_TOKEN is required');
    if (!this.userId) throw new Error('IG_USER_ID is required');
  }

  /**
   * Search for a hashtag and return its ID.
   * https://developers.facebook.com/docs/instagram-api/reference/ig-hashtag-search
   */
  async searchHashtagId(tag: string): Promise<string> {
    const cleanTag = tag.replace(/^#/, '').toLowerCase();
    const url =
      `${this.baseUrl}/ig_hashtag_search` +
      `?q=${encodeURIComponent(cleanTag)}` +
      `&user_id=${this.userId}` +
      `&access_token=${this.token}`;

    const res = await this.limit(() => fetchWithRetry<HashtagSearchResult[]>(url));

    const data = res.data;
    if (!data || data.length === 0) {
      throw new Error(`Hashtag not found: ${cleanTag}`);
    }
    return data[0].id;
  }

  /**
   * Get top media for a hashtag.
   * https://developers.facebook.com/docs/instagram-api/reference/ig-hashtag/top-media
   */
  async getHashtagTopMedia(hashtagId: string, limit = 25): Promise<HashtagMedia[]> {
    return this.fetchHashtagMedia(hashtagId, 'top_media', limit);
  }

  /**
   * Get recent media for a hashtag.
   * https://developers.facebook.com/docs/instagram-api/reference/ig-hashtag/recent-media
   */
  async getHashtagRecentMedia(hashtagId: string, limit = 25): Promise<HashtagMedia[]> {
    return this.fetchHashtagMedia(hashtagId, 'recent_media', limit);
  }

  private async fetchHashtagMedia(
    hashtagId: string,
    edge: 'top_media' | 'recent_media',
    maxItems: number,
  ): Promise<HashtagMedia[]> {
    const fields = 'id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count';
    const url =
      `${this.baseUrl}/${hashtagId}/${edge}` +
      `?user_id=${this.userId}` +
      `&fields=${fields}` +
      `&limit=${Math.min(maxItems, 50)}` +
      `&access_token=${this.token}`;

    const res = await this.limit(() => fetchWithRetry<RawHashtagMedia[]>(url));
    const items = res.data ?? [];

    // Debug: print first raw item to inspect available fields
    if (items.length > 0) {
      console.log('    [debug] Sample raw media item:', JSON.stringify(items[0], null, 2));
    }

    return items.slice(0, maxItems).map(parseMediaItem);
  }
}

function parseMediaItem(raw: RawHashtagMedia): HashtagMedia {
  return {
    media_id: raw.id,
    owner_account_id: raw.owner?.id ?? null,
    caption: raw.caption ?? null,
    permalink: raw.permalink ?? null,
    timestamp: raw.timestamp ?? null,
    media_type: raw.media_type ?? null,
    like_count: raw.like_count ?? null,
    comments_count: raw.comments_count ?? null,
  };
}
