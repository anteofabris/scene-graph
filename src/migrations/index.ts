import type { Migration } from './runner.js';
import * as m001 from './001_initial_schema.js';

export const allMigrations: Migration[] = [m001];

export { runMigrations, getAppliedMigrations } from './runner.js';
