import type { Migration } from './runner.js';
import * as m001 from './001_initial_schema.js';
import * as m002 from './002_hashtags_table.js';
import * as m003 from './003_hashtags_simplify.js';

export const allMigrations: Migration[] = [m001, m002, m003];

export { runMigrations, getAppliedMigrations } from './runner.js';
