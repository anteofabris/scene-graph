import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const DEFAULT_HASHTAGS_PATH = './config/hashtags.txt';

export function loadHashtagsFromFile(filePath?: string): string[] {
  const p = resolve(filePath ?? DEFAULT_HASHTAGS_PATH);
  if (!existsSync(p)) return [];

  return readFileSync(p, 'utf-8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map((tag) => tag.replace(/^#/, '').toLowerCase());
}

export function parseHashtagsCsv(csv: string): string[] {
  return csv
    .split(',')
    .map((t) => t.trim().replace(/^#/, '').toLowerCase())
    .filter((t) => t.length > 0);
}

export function resolveHashtags(
  cliHashtags: string | undefined,
  maxHashtags: number,
): string[] {
  let tags: string[];

  if (cliHashtags) {
    tags = parseHashtagsCsv(cliHashtags);
  } else {
    tags = loadHashtagsFromFile();
    if (tags.length === 0) {
      throw new Error(
        'No hashtags provided. Use --hashtags=a,b,c or create config/hashtags.txt',
      );
    }
  }

  // Dedupe
  tags = [...new Set(tags)];

  if (tags.length > maxHashtags) {
    console.log(`Limiting to first ${maxHashtags} hashtags (of ${tags.length})`);
    tags = tags.slice(0, maxHashtags);
  }

  return tags;
}
