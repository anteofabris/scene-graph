/** Instagram profile — fields may be absent for non-owned accounts */
export interface IgProfile {
  id: string;
  username: string;
  name?: string;
  biography?: string;
  followers_count?: number;
  follows_count?: number;
  media_count?: number;
  profile_picture_url?: string;
  website?: string;
  fetched_at: string;
}

/** Instagram media object — partial fields expected */
export interface IgPost {
  id: string;
  profile_id: string;
  caption?: string;
  media_type?: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM';
  media_url?: string;
  permalink?: string;
  timestamp?: string;
  like_count?: number;
  comments_count?: number;
  fetched_at: string;
}

/** A generated engagement plan to execute manually */
export interface EngagementPlan {
  id: string;
  created_at: string;
  target_profiles: string[];
  actions: EngagementAction[];
}

export interface EngagementAction {
  type: 'comment' | 'like' | 'follow' | 'story_view' | 'dm';
  target_username: string;
  target_post_id?: string;
  suggested_text?: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
}
