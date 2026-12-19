// Lint the reviewed demo blob under NightGuard's existing type-aware source configuration.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { ESLint } from 'eslint';
import { source } from '../packages/shared/dist/phase2/sonar.js';
import { digest } from '../packages/shared/dist/phase3/contracts.js';

const text = readFileSync(join('worktrees', digest.parse(process.argv[2]), source), 'utf8');
const results = await new ESLint().lintText(text, { filePath: source });
if (results.length !== 1 || results[0].errorCount || results[0].warningCount) {
  throw new Error('Candidate lint failed');
}
