export interface PlanOptions {
  date: string;
  budgetFollows: number;
  budgetLikes: number;
  budgetComments: number;
}

export interface SeedAccount {
  accountId: string;
  username: string;
  category: string;
  followers: number | null;
  weightedDegree: number;
  clusterId: string;
  score: number;
  recipe: MiningRecipe;
}

export interface MiningRecipe {
  instructions: string[];
  timeEstimate: string;
  followersToScan: number;
}

export interface ActionBudget {
  light: number;
  medium: number;
  heavy: number;
  totalFollows: number;
  totalLikes: number;
  totalComments: number;
}

export interface DailyPlan {
  date: string;
  generatedAt: string;
  focusCluster: {
    clusterId: string;
    size: number;
    categoryMix: Record<string, number>;
    topHashtags: string[];
    avgEdgeWeight: number;
  };
  budget: ActionBudget;
  seeds: SeedAccount[];
  commentTemplates: string[];
  decisionRules: string[];
  actionRecipes: {
    light: string[];
    medium: string[];
    heavy: string[];
  };
}
