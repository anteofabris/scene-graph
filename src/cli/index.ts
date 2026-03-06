#!/usr/bin/env node

import { Command } from 'commander';
import { config } from 'dotenv';
import { classifyCommand } from './classify-command.js';
import { clusterCommand, clustersReportCommand } from './cluster-commands.js';
import { dailyCommand } from './daily-command.js';
import { dbMigrateCommand, dbStatusCommand } from './db-commands.js';
import { edgesCommand } from './edges-command.js';
import { emailCommand } from './email-command.js';
import { igSmokeCommand } from './ig-commands.js';
import { ingestCommand } from './ingest-command.js';
import { planCommand } from './plan-command.js';
import { signalsCommand } from './signals-command.js';
import { statsCommand } from './stats-command.js';
import { validateCommand } from './validate-command.js';

config();

const program = new Command();

program
  .name('ig-scene')
  .description('Instagram scene analysis and manual engagement planning via the Graph API')
  .version('0.1.0');

program
  .command('db:migrate')
  .description('Run pending database migrations')
  .action(dbMigrateCommand);

program
  .command('db:status')
  .description('Show migration status and table row counts')
  .action(dbStatusCommand);

program
  .command('ig:smoke')
  .description('Smoke-test Instagram Graph API connectivity')
  .requiredOption('--tag <hashtag>', 'Hashtag to search (without #)')
  .option('--topN <n>', 'Number of top media items to fetch', '5')
  .option('--recentN <n>', 'Number of recent media items to fetch', '5')
  .action(igSmokeCommand);

program
  .command('ingest')
  .description('Ingest hashtag media and accounts from the Instagram Graph API')
  .option('--hashtags <tags>', 'Comma-separated hashtags (or reads config/hashtags.txt)')
  .option('--maxHashtags <n>', 'Max hashtags to process', '20')
  .option('--topN <n>', 'Top media items per hashtag', '15')
  .option('--recentN <n>', 'Recent media items per hashtag', '25')
  .option('--dryRun', 'Show what would happen without API calls or DB writes', false)
  .action(ingestCommand);

program
  .command('classify')
  .description('Classify accounts by category (heuristic + optional Gemini fallback)')
  .option('--viewportDays <n>', 'Only classify accounts seen within N days', '60')
  .option('--minConfidence <n>', 'Heuristic confidence threshold for Gemini fallback', '0.7')
  .option('--force', 'Re-classify even if Gemini cache is fresh', false)
  .action(classifyCommand);

program
  .command('signals')
  .description('Generate account signals from media, classifications, and profiles')
  .option('--viewportDays <n>', 'Only process accounts seen within N days', '60')
  .action(signalsCommand);

program
  .command('edges')
  .description('Compute account similarity edges from shared signals')
  .option('--viewportDays <n>', 'Only process accounts seen within N days', '60')
  .action(edgesCommand);

program
  .command('cluster')
  .description('Run Louvain community detection on account edges')
  .option('--viewportDays <n>', 'Viewport for context (stored in params)', '60')
  .action(clusterCommand);

program
  .command('clusters:report')
  .description('Print summaries of the top 10 clusters from the latest run')
  .action(clustersReportCommand);

program
  .command('stats')
  .description('Show classification counts, confidence, and data quality stats')
  .action(statsCommand);

program
  .command('plan')
  .description('Generate a daily manual engagement plan')
  .option('--date <date>', 'Plan date (YYYY-MM-DD or "today")', 'today')
  .option('--budgetFollows <n>', 'Max follows for the day', '100')
  .option('--budgetLikes <n>', 'Max likes for the day', '240')
  .option('--budgetComments <n>', 'Max comments for the day', '50')
  .action(planCommand);

program
  .command('email')
  .description('Email the daily plan markdown')
  .option('--date <date>', 'Plan date to send (YYYY-MM-DD or "today")', 'today')
  .action(emailCommand);

program
  .command('validate')
  .description('Check DB, env vars, API connectivity, and plan tolerance')
  .option('--checkIg', 'Also test Instagram Graph API connectivity', false)
  .action(validateCommand);

program
  .command('daily')
  .description('Run the full daily pipeline: ingest -> classify -> signals -> edges -> cluster -> plan -> email')
  .option('--refreshHashtags <n>', 'Max hashtags to refresh during ingest', '10')
  .option('--topN <n>', 'Top media per hashtag during refresh', '5')
  .option('--recentN <n>', 'Recent media per hashtag during refresh', '10')
  .option('--budgetFollows <n>', 'Max follows for the day', '100')
  .option('--budgetLikes <n>', 'Max likes for the day', '240')
  .option('--budgetComments <n>', 'Max comments for the day', '50')
  .option('--viewportDays <n>', 'Viewport for classification/signals/edges', '60')
  .option('--ignoreSleepWindow', 'Run even during 02:00-08:00 local time', false)
  .action(dailyCommand);

program.parse();
