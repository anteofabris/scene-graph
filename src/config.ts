import { resolve } from 'node:path';

export interface Config {
  dbPath: string;
  igAccessToken: string;
  igUserId: string;
  igApiVersion: string;
  geminiApiKey: string;
  geminiModel: string;
  geminiCacheDays: number;
  planEmailTo: string;
  planEmailFrom: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpSecure: boolean;
}

export function loadConfig(): Config {
  return {
    dbPath: resolve(process.env.DB_PATH ?? './data/scene_engine.sqlite'),
    igAccessToken: process.env.IG_ACCESS_TOKEN ?? '',
    igUserId: process.env.IG_USER_ID ?? '',
    igApiVersion: process.env.IG_API_VERSION ?? 'v21.0',
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    geminiModel: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
    geminiCacheDays: Number.parseInt(process.env.GEMINI_CACHE_DAYS ?? '30', 10),
    planEmailTo: process.env.PLAN_EMAIL_TO ?? '',
    planEmailFrom: process.env.PLAN_EMAIL_FROM ?? '',
    smtpHost: process.env.SMTP_HOST ?? '',
    smtpPort: Number.parseInt(process.env.SMTP_PORT ?? '587', 10),
    smtpUser: process.env.SMTP_USER ?? '',
    smtpPass: process.env.SMTP_PASS ?? '',
    smtpSecure: process.env.SMTP_SECURE === 'true',
  };
}
