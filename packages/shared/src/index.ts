import { z } from 'zod';

// Keep scanner arguments single, unambiguous values. Never spread process.env into output.
const sonarIdentifiers = z.object({
  SONAR_ORGANIZATION: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/),
  SONAR_PROJECT_KEY: z.string().regex(/^[a-zA-Z0-9_.:-]+$/).regex(/\D/),
});

export type SonarIdentifiers = z.infer<typeof sonarIdentifiers>;

export function parseSonarIdentifiers(env: NodeJS.ProcessEnv): SonarIdentifiers {
  const result = sonarIdentifiers.safeParse(env);
  if (!result.success) {
    const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
    throw new Error(`Missing or invalid Sonar settings: ${[...fields].join(', ')}`);
  }
  return result.data;
}
