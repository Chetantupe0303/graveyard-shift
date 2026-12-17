import { describe, expect, it } from 'vitest';
import { parseSonarIdentifiers } from '../../packages/shared/src/index.js';

const identifiers = { SONAR_ORGANIZATION: 'example-org', SONAR_PROJECT_KEY: 'org:repo_1.0' };

describe('Sonar CI configuration', () => {
  it('returns just the identifiers, never credentials or unrelated variables', () => {
    expect(parseSonarIdentifiers({ ...identifiers, SONAR_TOKEN: 'fixture', PATH: 'unrelated' }))
      .toStrictEqual(identifiers);
  });

  it('names all missing settings without exposing input values', () => {
    expect(() => parseSonarIdentifiers({})).toThrowError(
      'Missing or invalid Sonar settings: SONAR_ORGANIZATION, SONAR_PROJECT_KEY',
    );
  });

  it.each(['', ' ', '1234', 'a b', 'foo/bar', 'foo\n-Dsonar.skip=true', 'foo;bar'])(
    'rejects an unsafe or invalid project key: %j', (projectKey) => {
      expect(() => parseSonarIdentifiers({ ...identifiers, SONAR_PROJECT_KEY: projectKey }))
        .toThrowError(/^Missing or invalid Sonar settings: SONAR_PROJECT_KEY$/);
    },
  );

  it.each(['', '-Doverride', 'org name', 'org\n', 'example.invalid/path'])(
    'rejects an unsafe organization: %j', (organization) => {
      expect(() => parseSonarIdentifiers({ ...identifiers, SONAR_ORGANIZATION: organization }))
        .toThrowError(/^Missing or invalid Sonar settings: SONAR_ORGANIZATION$/);
    },
  );
});
