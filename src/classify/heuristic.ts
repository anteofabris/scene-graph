import { KEYWORD_RULES } from './keywords.js';
import type { AccountRow, Category, ClassificationResult, HeuristicEvidence } from './types.js';

export function classifyHeuristic(account: AccountRow): ClassificationResult {
  const text = buildSearchText(account);
  const domain = extractDomain(account.website);

  let bestCategory: Category = 'other';
  let bestScore = 0;
  let bestEvidence: HeuristicEvidence = { matched_keywords: [], signals: [] };

  for (const rule of KEYWORD_RULES) {
    const evidence: HeuristicEvidence = { matched_keywords: [], signals: [] };
    let score = 0;

    // Bio/name keyword matches
    for (const kw of rule.bioKeywords) {
      if (text.includes(kw)) {
        evidence.matched_keywords.push(kw);
        score += 1;
      }
    }

    // Business category match (strong signal)
    if (account.business_category) {
      const bc = account.business_category.toLowerCase();
      for (const cat of rule.businessCategories) {
        if (bc.includes(cat)) {
          evidence.signals.push(`business_category:${account.business_category}`);
          score += 3;
          break;
        }
      }
    }

    // Domain match
    if (domain) {
      for (const dp of rule.domainPatterns) {
        if (domain.includes(dp)) {
          evidence.signals.push(`domain:${domain}`);
          score += 2;
          break;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestCategory = rule.category;
      bestEvidence = evidence;
    }
  }

  // Convert score to confidence 0..1
  // 1 keyword = 0.3, 2 = 0.5, 3 = 0.65, business_cat alone = 0.65, etc.
  const confidence = scoreToConfidence(bestScore);

  return {
    category: bestCategory,
    confidence,
    evidence: bestEvidence,
    model: 'heuristic',
  };
}

function buildSearchText(account: AccountRow): string {
  const parts: string[] = [];
  if (account.username) parts.push(account.username);
  if (account.name) parts.push(account.name);
  if (account.bio) parts.push(account.bio);
  return parts.join(' ').toLowerCase();
}

function extractDomain(website: string | null): string | null {
  if (!website) return null;
  try {
    return new URL(website.startsWith('http') ? website : `https://${website}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function scoreToConfidence(score: number): number {
  if (score <= 0) return 0;
  // Asymptotic curve: 1 - e^(-0.35 * score)
  return Math.min(0.99, 1 - Math.exp(-0.35 * score));
}
