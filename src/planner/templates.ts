export const COMMENT_TEMPLATES = [
  'This is really good, love the direction you are taking.',
  'The energy in this is unreal. Following for more.',
  'Just discovered your work, seriously impressive stuff.',
  'This stopped my scroll. Really well done.',
  'Been looking for exactly this kind of sound/vibe.',
  'Huge fan of what you are building here.',
  'The quality keeps getting better. Respect.',
  'This deserves way more attention. Great work.',
  'Really feeling this one. Keep it coming.',
  'Saved this for later. Absolutely love it.',
];

export const DECISION_RULES = [
  'Apply HEAVY if their most recent post (< 48h old) aligns with your scene keywords or hashtags.',
  'Apply HEAVY if their bio mentions a role you want to connect with (musician, promoter, booker, photographer).',
  'Apply MEDIUM if they have 2+ posts in the last week with good engagement (likes > 5% of followers).',
  'Apply MEDIUM if they follow 3+ accounts you recognize from your scene.',
  'Apply LIGHT as default for any profile that looks active and relevant.',
  'SKIP if the account is private with no bio, or clearly a brand/corporate account outside your niche.',
  'SKIP if the account has not posted in 30+ days.',
  'Spread actions across the session: do not follow 20 accounts in 2 minutes.',
];

export const ACTION_RECIPES = {
  light: [
    'Follow the account.',
    'Like their most recent post.',
  ],
  medium: [
    'Follow the account.',
    'Like their 2 most recent posts.',
  ],
  heavy: [
    'Follow the account.',
    'Like their 2 most recent posts.',
    'Leave a genuine comment on the post that resonates most (use a template or write your own).',
  ],
};
