import { defineConfig } from 'vitest/config';

// Requires an installed Chrome and the production build; never select a real ledger.
export default defineConfig({ test: { include: ['tests/e2e/*.spec.ts'], testTimeout: 90000 } });
