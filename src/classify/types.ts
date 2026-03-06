export const CATEGORIES = [
  'band',
  'label',
  'venue',
  'festival',
  'visual_aesthetic',
  'other',
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface HeuristicEvidence {
  matched_keywords: string[];
  signals: string[];
}

export interface ClassificationResult {
  category: Category;
  confidence: number;
  evidence: HeuristicEvidence;
  model: 'heuristic' | 'gemini';
}

export interface GeminiResponse {
  category: string;
  confidence: number;
  reasons: string[];
}

export interface AccountRow {
  id: string;
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  business_category: string | null;
  followers: number | null;
}
