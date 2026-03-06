/** Raw Graph API response envelope */
export interface GraphApiResponse<T> {
  data?: T;
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
  };
  error?: GraphApiError;
}

export interface GraphApiError {
  message: string;
  type: string;
  code: number;
  error_subcode?: number;
  fbtrace_id?: string;
}

/** Hashtag search result */
export interface HashtagSearchResult {
  id: string;
  name?: string;
}

/** Raw media item from the hashtag media edge */
export interface RawHashtagMedia {
  id: string;
  caption?: string;
  media_type?: string;
  media_url?: string;
  permalink?: string;
  timestamp?: string;
  like_count?: number;
  comments_count?: number;
  // owner is only available on some endpoints
  owner?: { id: string };
}

/** Parsed media item with defensive nulls */
export interface HashtagMedia {
  media_id: string;
  owner_account_id: string | null;
  caption: string | null;
  permalink: string | null;
  timestamp: string | null;
  media_type: string | null;
  like_count: number | null;
  comments_count: number | null;
}
