import { env } from 'node:process';
import { parseSonarIdentifiers } from '../packages/shared/dist/index.js';

parseSonarIdentifiers(env);
