import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DailyPlan } from './types.js';

export function writePlanOutputs(plan: DailyPlan): { jsonPath: string; mdPath: string } {
  const dir = resolve('./output');
  mkdirSync(dir, { recursive: true });

  const base = `daily_plan_${plan.date}`;
  const jsonPath = resolve(dir, `${base}.json`);
  const mdPath = resolve(dir, `${base}.md`);

  writeFileSync(jsonPath, JSON.stringify(plan, null, 2));
  writeFileSync(mdPath, renderMarkdown(plan));

  return { jsonPath, mdPath };
}

function renderMarkdown(plan: DailyPlan): string {
  const lines: string[] = [];

  lines.push(`# Daily Engagement Plan - ${plan.date}`);
  lines.push('');
  lines.push(`Generated: ${plan.generatedAt}`);
  lines.push('');

  // Focus cluster
  lines.push('## Focus Cluster');
  lines.push('');
  lines.push(`- **Cluster:** ${plan.focusCluster.clusterId}`);
  lines.push(`- **Size:** ${plan.focusCluster.size} accounts`);
  lines.push(`- **Avg edge weight:** ${plan.focusCluster.avgEdgeWeight}`);
  const catStr = Object.entries(plan.focusCluster.categoryMix)
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `${c} (${n})`)
    .join(', ');
  lines.push(`- **Category mix:** ${catStr}`);
  if (plan.focusCluster.topHashtags.length > 0) {
    lines.push(`- **Top hashtags:** ${plan.focusCluster.topHashtags.map((t) => `#${t}`).join(', ')}`);
  }
  lines.push('');

  // Budget
  lines.push('## Daily Budget');
  lines.push('');
  lines.push(`| Tier | Actions | Follows | Likes | Comments |`);
  lines.push(`|------|---------|---------|-------|----------|`);
  lines.push(`| Light (70%) | ${plan.budget.light} | ${plan.budget.light} | ${plan.budget.light} | 0 |`);
  lines.push(`| Medium (20%) | ${plan.budget.medium} | ${plan.budget.medium} | ${plan.budget.medium * 2} | 0 |`);
  lines.push(`| Heavy (10%) | ${plan.budget.heavy} | ${plan.budget.heavy} | ${plan.budget.heavy * 2} | ${plan.budget.heavy} |`);
  lines.push(`| **Total** | **${plan.budget.light + plan.budget.medium + plan.budget.heavy}** | **${plan.budget.totalFollows}** | **${plan.budget.totalLikes}** | **${plan.budget.totalComments}** |`);
  lines.push('');

  // Action recipes
  lines.push('## Action Recipes');
  lines.push('');
  lines.push('### Light (default tier)');
  for (const step of plan.actionRecipes.light) {
    lines.push(`1. ${step}`);
  }
  lines.push('');
  lines.push('### Medium');
  for (const step of plan.actionRecipes.medium) {
    lines.push(`1. ${step}`);
  }
  lines.push('');
  lines.push('### Heavy');
  for (const step of plan.actionRecipes.heavy) {
    lines.push(`1. ${step}`);
  }
  lines.push('');

  // Decision rules
  lines.push('## Decision Rules');
  lines.push('');
  for (const rule of plan.decisionRules) {
    lines.push(`- ${rule}`);
  }
  lines.push('');

  // Seed accounts
  lines.push(`## Seed Accounts to Mine (${plan.seeds.length})`);
  lines.push('');
  lines.push('Visit each profile below, open their Followers tab, and apply action recipes to the best matches you find.');
  lines.push('');

  for (let i = 0; i < plan.seeds.length; i++) {
    const seed = plan.seeds[i];
    const followerStr = seed.followers !== null ? `${seed.followers} followers` : 'followers unknown';
    lines.push(`### ${i + 1}. @${seed.username}`);
    lines.push('');
    lines.push(`- **Category:** ${seed.category}`);
    lines.push(`- **Followers:** ${followerStr}`);
    lines.push(`- **Hub score:** ${seed.weightedDegree.toFixed(2)}`);
    lines.push(`- **Selection score:** ${seed.score}`);
    lines.push('');
    lines.push('**Instructions:**');
    lines.push('');
    for (const step of seed.recipe.instructions) {
      if (step.startsWith('  ')) {
        lines.push(`  ${step.trim()}`);
      } else {
        lines.push(`1. ${step}`);
      }
    }
    lines.push('');
    lines.push(`*Time estimate: ${seed.recipe.timeEstimate} | Scan ${seed.recipe.followersToScan} followers*`);
    lines.push('');
  }

  // Comment templates
  lines.push('## Comment Templates');
  lines.push('');
  lines.push('Use these when applying Heavy tier. Personalize slightly for each account.');
  lines.push('');
  for (let i = 0; i < plan.commentTemplates.length; i++) {
    lines.push(`${i + 1}. "${plan.commentTemplates[i]}"`);
  }
  lines.push('');

  // Footer
  lines.push('---');
  lines.push('');
  lines.push('*This plan is for manual execution only. All actions must be performed by you inside the Instagram app. Spread actions across the day for best results.*');
  lines.push('');

  return lines.join('\n');
}
