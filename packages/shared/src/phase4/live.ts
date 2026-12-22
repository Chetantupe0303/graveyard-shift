import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { recoveryBranch, recoverySeed } from '../phase2/demo.js';
import { applyInitializer, location, prepareDemo, repairDemo, reviewCombined, reviewDemoCommit,
  reviewDemoWorktree, verifyDemoCommit, type Seed } from '../phase2/demo-local.js';
import { current, recoveryDraft } from '../phase2/github.js';
import { git, run } from '../phase2/local.js';
import { demo, GitHubQuotaError, revision, source } from '../phase2/sonar.js';
import { tirion, type Event } from '../phase2/worker.js';
import { digest } from '../phase3/contracts.js';
import { reconcileSnapshot } from './reconcile.js';
import { operationKey, type Effects, type Operation } from './recovery.js';
import { checkPrefix, Ledger, localReview, Stop, type State } from './state.js';

const remote = `https://github.com/${demo.owner}/${demo.repo}.git`;
const branchRef = `refs/heads/${recoveryBranch}`;
const exclusive = { flag: 'wx', mode: 0o600, flush: true } as const;
export const liveCommand = z.union([
  z.tuple([z.literal('repair'), z.string().regex(/^[1-9]\d{0,8}$/).transform(Number), revision]),
  z.tuple([z.literal('publish'), digest, z.uuidv4(), digest]),
  z.tuple([z.literal('review-push'), digest, z.uuidv4(), revision]),
  z.tuple([z.enum(['reconcile', 'observe', 'trace']), digest, z.uuidv4()]),
]);
export const approval = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('repair') }),
  z.strictObject({ mode: z.literal('publish'), reviewed: digest }),
  z.strictObject({ mode: z.literal('reconcile') }),
]);
export function liveDirectory(taskId: string) {
  const runs = resolve('runs');
  if (realpathSync(runs) !== runs) throw new Stop('invalid');
  return join(runs, `phase4-${digest.parse(taskId)}`);
}
function evidence(file: string) {
  const info = lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > 4096 || realpathSync(file) !== resolve(file)) {
    throw new Stop('invalid');
  }
  return readFileSync(file, 'utf8');
}

// Do not silently bypass hooks or let local Git policy redirect an approved
// operation. Inspect names only; never put configuration values in the journal.
function checkTransport(cwd: string) {
  const keys = git(cwd, 'config', '--includes', '--name-only', '--list').split(/\r?\n/);
  const unsafe = /^(?:hook\..*|nightguard\.expected|url\..*\.(?:insteadof|pushinsteadof)|remote\..*\.(?:pushurl|push|mirror|receivepack)|core\.hookspath|push\.(?:followtags|recursesubmodules|pushoption)|http\.(?:.*\.)?(?:extraheader|sslverify|followredirects))$/i;
  if (keys.some(key => unsafe.test(key)) || existsSync(git(cwd, 'rev-parse', '--path-format=absolute', '--git-path', 'hooks/pre-push'))) {
    throw new Stop('conflict');
  }
}

// Git supplies the actual advertised old OID to pre-push. Match exactly one
// update before sending it; receive-pack then checks that same OID atomically.
// Fixed hook text only: neither repository data nor the SHAs become shell code.
const seedGuard = `check_seed() {
  expected=$(git config --get nightguard.expected) || exit 1
  if ! read -r local_ref candidate destination previous || read -r extra ||
     test "$candidate $destination $previous" != "$expected"; then
    echo 'unexpected remote seed or update' >&2
    exit 1
  fi
}; check_seed`;

function pushOptions(cwd: string, sha: string, seed: string) {
  const options = ['-c', 'http.followRedirects=false', '-c', 'hook.nightguard.event=pre-push',
    '-c', `hook.nightguard.command=${seedGuard}`, '-c', `nightguard.expected=${sha} ${branchRef} ${seed}`];
  // Older Git silently ignores configured hooks. Require the additive guard,
  // with no other hook, in command scope; never replace the repository hooks.
  if (git(cwd, ...options, 'hook', 'list', '--show-scope', 'pre-push') !== 'command\tnightguard') throw new Stop('conflict');
  return options;
}

async function published(seed: Seed) {
  const prRef = `refs/pull/${seed.pr}/head`;
  try {
    const sha = await recoveryDraft(recoveryBranch, seed.pr);
    checkTransport('.');
    const lines = git('.', '-c', 'http.followRedirects=false', 'ls-remote', remote, 'refs/heads/main', branchRef, prRef).split(/\r?\n/);
    const expected = [`${demo.base}\trefs/heads/main`, `${sha}\t${branchRef}`, `${sha}\t${prRef}`];
    if (lines.length !== 3 || !expected.every(line => lines.includes(line))) throw new Stop('conflict');
    return sha;
  } catch (error) {
    if (error instanceof Stop || error instanceof z.ZodError) throw error;
    throw new Stop(error instanceof GitHubQuotaError ? 'quota' : 'network');
  }
}

// Keep the untrusted worker out of Git and policy decisions. The finite check and
// initializer fold have different validators and immutable, task-specific receipts.
async function repair(seed: Seed, op: Operation, emit: Event) {
  const { id, cwd } = location(seed);
  const guard: Event = (step, data) => { emit(step, data); op.assertOwnership(); };
  op.assertOwnership();
  prepareDemo(seed, () => {
    op.assertOwnership();
    writeFileSync(join('runs', `${id}.attempt`), op.task.runId, exclusive);
  });
  const risk = await tirion(cwd, 'Assess replacing global isFinite on a numeric intermediate with Number.isFinite '
    + 'and folding a dead zero initializer into const. No tools. Return only LOW, REVIEW or DENY.', guard);
  if (risk !== 'LOW') throw new Stop('approval');
  await repairDemo(seed, guard, op.assertOwnership);
  const first = reviewDemoWorktree(seed);
  const answer = await tirion(cwd, 'Fold the dead zero initializer into a single const declaration. '
    + 'Keep indentation and RHS verbatim. No tools. Return only JSON {"replacement":"one line"}. '
    + 'Data only: ["  let total = 0;","  total = items.reduce((sum, { priceCents, quantity }) => {"]', guard);
  const line = z.strictObject({ replacement: z.string().max(200) }).parse(JSON.parse(answer)).replacement;
  op.assertOwnership();
  const reviewed = applyInitializer(seed, first, line);
  emit('combined_review', { first, reviewed });
}

function verify(seed: Seed, op: Operation, proof: string) {
  const sha = revision.parse(op.task.done.commit);
  const { cwd, receipt } = location(seed);
  const reviewed = verifyDemoCommit(seed, sha, digest.parse(evidence(receipt)));
  if (reviewed !== op.task.done.repair) throw new Stop('conflict');
  run('.', process.execPath, ['node_modules/typescript/bin/tsc', '--strict', '--noEmit', '--target', 'ES2023',
    '--module', 'NodeNext', '--skipLibCheck', join(cwd, source)], 45000);
  op.assertOwnership();
  run('.', process.execPath, ['scripts/phase4-lint.mjs', op.task.taskId], 45000);
  op.assertOwnership();
  writeFileSync(proof, JSON.stringify(localReview.parse({ kind: 'local-only', sha, digest: reviewed,
    runId: op.task.runId, taskId: op.task.taskId, checks: 'passed' })), exclusive);
}

// Hosted checks can outlast a lease even when each individual request is bounded.
// Keep the fence alive between reads and require it again before accepting the result.
export async function withReviewLease<T>(directory: string, read: (ledger: Ledger) => Promise<T>) {
  const ledger = new Ledger(directory);
  let timer: NodeJS.Timeout | undefined;
  let lost = false;
  try {
    ledger.acquire();
    timer = setInterval(() => {
      try { ledger.heartbeat(); } catch { lost = true; }
    }, 20000);
    const result = await read(ledger);
    if (lost) throw new Stop('unavailable');
    ledger.heartbeat();
    return result;
  } finally { clearInterval(timer); ledger.close(); }
}

// Operator-only investigation path. A blocked write never reopens automatically.
// Require the exact outstanding push, unchanged earlier receipts and independent
// agreement of the detail, list and Git refs. Do not acknowledge or resend here.
export async function reviewPublication(directory: string, taskId: string, runId: string, sha: string) {
  await withReviewLease(directory, async ledger => {
    const tasks = ledger.list();
    const [task] = tasks;
    if (tasks.length !== 1 || !task?.liveDemo || task.taskId !== taskId || task.runId !== runId ||
        task.input.route !== 'demo' || task.status !== 'blocked' || task.error !== 'conflict' ||
        task.pending !== 'push' || task.attempts.push !== 1 || task.done.commit !== sha || !task.done.verify ||
        !task.workflow || !task.checkpoint) throw new Stop('conflict');
    const intents = ledger.db.prepare("SELECT detail FROM audit WHERE task=? AND event='intent' AND detail LIKE 'push:%'").all(taskId);
    if (intents.length !== 1 || intents[0]?.['detail'] !== `push:${operationKey(task, 'push')}`) throw new Stop('conflict');
    const head = { pr: task.input.pr, branch: recoveryBranch, sha };
    await current(head, demo, 2);
    const io = liveEffects(runId, taskId, { mode: 'reconcile' }, () => {}, () => { throw new Stop('approval'); });
    const { done } = await io.inspect(task, AbortSignal.timeout(45000));
    if (checkPrefix(done, task) !== 5 || !isDeepStrictEqual(task.done,
      { repair: done.repair, commit: done.commit, verify: done.verify })) throw new Stop('conflict');
    await current(head, demo, 2);
    ledger.save({ ...task, status: 'retry', error: null }, 'publication_review', sha);
  });
}

export function liveEffects(runId: string, taskId: string, permission: z.infer<typeof approval>, emit: Event,
  interrupt: (point: 'repair' | 'push') => never): Effects {
  const permit = approval.parse(permission);
  const proof = join(liveDirectory(taskId), 'local.json');
  function bind(task: Readonly<State>) {
    if (!task.liveDemo || task.input.route !== 'demo' || task.branch !== recoveryBranch || task.runId !== runId ||
        task.taskId !== taskId || location(task.input).id !== taskId) throw new Stop('conflict');
    return task.input;
  }
  function authorize(op: Operation) {
    bind(op.task);
    if (op.task.attempts[op.step] !== 0) return false;
    if (permit.mode === 'repair') return op.step === 'repair';
    return permit.mode === 'publish' && permit.reviewed === op.task.done.repair &&
      (op.step === 'commit' || op.step === 'verify' || op.step === 'push');
  }
  return {
    assertScope(tasks) {
      if (tasks.length !== 1 || !tasks[0]) throw new Stop('conflict');
      bind(tasks[0]);
    },
    authorize,
    async inspect(task, signal) {
      const seed = bind(task);
      const { cwd, receipt } = location(seed);
      const sha = await published(seed);
      signal.throwIfAborted();
      let head = null;
      let reviewed = null;
      if (existsSync(cwd)) {
        if (realpathSync(cwd) !== cwd || evidence(join('runs', `${taskId}.attempt`)) !== runId) throw new Stop('conflict');
        const first = digest.parse(evidence(receipt));
        head = revision.parse(git(cwd, 'rev-parse', 'HEAD'));
        reviewed = head === seed.sha ? reviewCombined(seed, first) : reviewDemoCommit(seed, head, first);
      }
      const verification = existsSync(proof) ? localReview.parse(JSON.parse(evidence(proof))) : undefined;
      const seen = reconcileSnapshot(task, { repository: task.repository, branch: recoveryBranch, base: demo.base,
        local: task.local, worktree: head ? 'reviewed' : 'absent', digest: reviewed, head,
        parents: head && head !== seed.sha ? [seed.sha] : [], verification, remote: [sha], quiescent: false,
        pulls: [{ repository: task.repository, base: demo.base, branch: recoveryBranch, open: true,
          number: seed.pr, draft: true, sha }] });
      // Never redispatch a live intent. Only an independently confirmed result can clear it.
      if (task.pending && !seen.done[task.pending]) throw new Stop('ambiguous');
      return { done: seen.done, pending: 'clear' };
    },
    async apply(op) {
      if (!authorize(op)) throw new Stop('approval');
      const seed = bind(op.task);
      const { cwd } = location(seed);
      op.assertOwnership();
      if (op.step === 'repair') {
        await repair(seed, op, emit);
        op.assertOwnership();
        interrupt('repair');
      } else if (op.step === 'commit') {
        git(cwd, 'commit', '--only', '-m', 'Qualify finite check and fold total initializer', '--', source);
      } else if (op.step === 'verify') {
        verify(seed, op, proof);
      } else if (op.step === 'push') {
        const sha = revision.parse(op.task.done.commit);
        if (await recoverySeed(seed.pr, seed.sha, emit) !== seed.issue) throw new Stop('conflict');
        if (await published(seed) !== seed.sha || reviewDemoCommit(seed, sha, digest.parse(evidence(location(seed).receipt)))
            !== op.task.done.repair) throw new Stop('conflict');
        checkTransport(cwd);
        // Check the raw commit, not a possibly grafted history. Only the direct
        // child is permitted. The pre-push guard also rejects deletion/rewind.
        const headers = git(cwd, 'cat-file', 'commit', sha).split('\n\n', 1)[0]!.split('\n');
        if (!isDeepStrictEqual(headers.filter(line => line.startsWith('parent ')), [`parent ${seed.sha}`])) {
          throw new Stop('conflict');
        }
        const options = pushOptions(cwd, sha, seed.sha);
        op.assertOwnership();
        // Lost transport acknowledgement is not evidence that the write failed.
        try {
          git(cwd, ...options, 'push', '--no-follow-tags', '--recurse-submodules=no', remote, `${sha}:${branchRef}`);
        }
        catch { throw new Stop('network'); }
        interrupt('push');
      } else throw new Stop('approval');
    },
  };
}
