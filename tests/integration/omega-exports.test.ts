import { FileDurableRunStore, runAgent as coreRunAgent } from '@future-agi/omega-core';
import { CommandSubagentRunner } from '@future-agi/omega-core/subagents';
import { FileMemoryStore } from '@future-agi/omega-memory';
import { defineHarness, runAgent } from '@future-agi/omega-sdk';
import { expect, it } from 'vitest';

it('loads the official Omega packages and shares the SDK runtime with core', () => {
  expect(runAgent).toBeTypeOf('function');
  expect(runAgent).toBe(coreRunAgent);
  expect(defineHarness).toBeTypeOf('function');
  expect(CommandSubagentRunner).toBeTypeOf('function');
  expect(FileDurableRunStore).toBeTypeOf('function');
  expect(FileMemoryStore).toBeTypeOf('function');
});
