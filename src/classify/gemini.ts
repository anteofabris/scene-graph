import { loadConfig } from '../config.js';
import { CATEGORIES, type AccountRow, type Category, type ClassificationResult, type GeminiResponse } from './types.js';

const DEFAULT_MODEL = 'gemini-2.0-flash';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export async function classifyWithGemini(account: AccountRow): Promise<ClassificationResult> {
  const cfg = loadConfig();
  if (!cfg.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is required for Gemini classification');
  }

  const model = cfg.geminiModel;
  const url = `${API_BASE}/${model}:generateContent?key=${cfg.geminiApiKey}`;

  const prompt = buildPrompt(account);

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 256,
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText}`);
  }

  const data = await res.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned empty response');
  }

  const parsed = parseGeminiResponse(text);

  return {
    category: parsed.category,
    confidence: parsed.confidence,
    evidence: {
      matched_keywords: [],
      signals: parsed.reasons,
    },
    model: 'gemini',
  };
}

function buildPrompt(account: AccountRow): string {
  const fields: string[] = [];
  fields.push(`Username: ${account.username}`);
  if (account.name) fields.push(`Display name: ${account.name}`);
  if (account.bio) fields.push(`Bio: ${account.bio}`);
  if (account.website) fields.push(`Website: ${account.website}`);
  if (account.business_category) fields.push(`Business category: ${account.business_category}`);

  const categoryList = CATEGORIES.join(', ');

  return `You are classifying an Instagram account into one of these categories: ${categoryList}

Account info:
${fields.join('\n')}

Classify this account. Respond with ONLY valid JSON, no markdown fences, no extra text:
{"category": "<one of: ${categoryList}>", "confidence": <0.0 to 1.0>, "reasons": ["reason1", "reason2"]}`;
}

function parseGeminiResponse(text: string): { category: Category; confidence: number; reasons: string[] } {
  // Strip markdown fences if present
  const cleaned = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

  let parsed: GeminiResponse;
  try {
    parsed = JSON.parse(cleaned) as GeminiResponse;
  } catch {
    throw new Error(`Failed to parse Gemini JSON: ${cleaned.slice(0, 200)}`);
  }

  // Validate category
  const cat = parsed.category?.toLowerCase() as Category;
  if (!CATEGORIES.includes(cat)) {
    throw new Error(`Gemini returned invalid category: ${parsed.category}`);
  }

  // Clamp confidence
  const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));

  const reasons = Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [];

  return { category: cat, confidence, reasons };
}
