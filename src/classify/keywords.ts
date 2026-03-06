import type { Category } from './types.js';

export interface KeywordRule {
  category: Category;
  /** Words/phrases to match in bio, name, username */
  bioKeywords: string[];
  /** Business category strings from IG API */
  businessCategories: string[];
  /** Website domain patterns */
  domainPatterns: string[];
}

export const KEYWORD_RULES: KeywordRule[] = [
  {
    category: 'band',
    bioKeywords: [
      'band', 'musician', 'singer', 'songwriter', 'rapper', 'dj',
      'producer', 'vocalist', 'drummer', 'guitarist', 'bassist',
      'music artist', 'recording artist', 'hip hop', 'rock band',
      'indie band', 'punk', 'metal', 'jazz', 'electronic music',
      'new album', 'new single', 'out now', 'tour dates', 'on tour',
      'listen now', 'stream now', 'link in bio', 'debut album',
      'ep out', 'lp out', 'beatmaker', 'mc ', 'emcee',
      'composer', 'instrumentalist', 'solo artist',
    ],
    businessCategories: [
      'musician/band', 'musician', 'music artist', 'artist',
      'music production', 'dj', 'record producer',
    ],
    domainPatterns: [
      'spotify.com', 'soundcloud.com', 'bandcamp.com', 'music.apple.com',
      'linktr.ee', 'distrokid.com', 'tunecore.com', 'cdbaby.com',
      'tidal.com', 'deezer.com', 'audiomack.com',
    ],
  },
  {
    category: 'label',
    bioKeywords: [
      'record label', 'records', 'recordings', 'music label', 'imprint',
      'releasing music', 'independent label', 'indie label',
      'label collective', 'record company', 'a&r', 'roster',
      'catalog', 'distribution', 'release', 'signees',
    ],
    businessCategories: [
      'record label', 'music production', 'media/news company',
    ],
    domainPatterns: [
      'records.com', 'recordings.com', 'label.com',
    ],
  },
  {
    category: 'venue',
    bioKeywords: [
      'venue', 'club', 'bar', 'pub', 'live music', 'concert hall',
      'music hall', 'nightclub', 'lounge', 'stage', 'event space',
      'tickets', 'box office', 'capacity', 'shows nightly',
      'open mic', 'all ages', 'doors open', 'tonight',
      'taproom', 'brewery', 'listening room',
    ],
    businessCategories: [
      'music venue', 'concert venue', 'performance & event venue',
      'bar', 'night club', 'lounge', 'event venue', 'live music venue',
    ],
    domainPatterns: [
      'eventbrite.com', 'ticketmaster.com', 'dice.fm',
    ],
  },
  {
    category: 'festival',
    bioKeywords: [
      'festival', 'fest', 'music festival', 'art festival',
      'annual', 'lineup', 'headliner', 'main stage',
      'camping', 'weekend pass', 'day pass', 'tickets on sale',
      'early bird', 'multi-day', 'outdoor event',
    ],
    businessCategories: [
      'festival', 'event', 'music festival', 'arts festival',
    ],
    domainPatterns: [],
  },
  {
    category: 'visual_aesthetic',
    bioKeywords: [
      'photographer', 'photography', 'visual artist', 'filmmaker',
      'videographer', 'creative director', 'graphic design',
      'illustrator', 'digital art', 'mixed media', 'collage',
      'art director', 'motion graphics', 'vj ', 'visuals',
      'album art', 'cover art', 'merch design', 'flyer design',
      'poster design', 'concert photography', 'music photography',
      'live photography', 'portrait', 'editorial',
    ],
    businessCategories: [
      'photographer', 'artist', 'graphic designer',
      'visual arts', 'art', 'design',
    ],
    domainPatterns: [
      'behance.net', 'dribbble.com', 'flickr.com',
      '500px.com', 'artstation.com',
    ],
  },
];
