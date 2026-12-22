import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { archiveTime, shiftWindow, stamp } from '../../apps/dashboard/src/clock.js';
import { coast, position } from '../../apps/dashboard/src/Spacecraft.js';
import { segments } from '../../apps/dashboard/src/LivingOrbit.js';
import { describe, expect, it } from 'vitest';
import {
  analyzeArchiveTimeline,
  analyzeWatchTimeline,
  arcPath,
  attestedRuntime,
  buildHackathonChecklist,
  buildMissionStatus,
  formatCostDisplay,
  formatDurationCompact,
  formatRuntime,
  groupEvents,
  polar,
  SIX_HOURS_MS,
  isLiveShift,
  shiftState,
} from '../../apps/dashboard/src/orbitMath.js';
import { archive as archiveSchema, type Entry, type Watch } from '../../apps/dashboard/src/contracts.js';
import { archive as loadArchive, matchAttestation } from '../../packages/shared/src/phase7/archive.js';
import { foundation } from '../../packages/shared/src/phase5/policy.js';
import { sample } from '../fixtures/dashboard.js';

const fixtureArchive = () => archiveSchema.parse(loadArchive());

function makeWatchShift(opts?: {
  mode?: 'live' | 'simulated';
  cleanExit?: boolean;
  spanMs?: number;
  unconfirmedPoll?: number;
  gate?: 'OK' | 'ERROR';
  change?: 'baseline' | 'stable' | 'changed' | 'regression' | 'recovered';
  scheduledMs?: number;
  costMicros?: number | null;
}): Watch {
  const id = randomUUID();
  const baseSha = 'a'.repeat(40);
  const digest = 'b'.repeat(64);
  const startMs = Date.parse('2026-12-20T16:30:00.000Z');
  const scheduledMs = opts?.scheduledMs ?? 7 * 3600_000;
  const pollMs = 300_000;
  const mode = opts?.mode ?? 'live';
  const spanMs = opts?.spanMs ?? 6 * 3600_000 + 39 * 60_000 + 29_000;
  const gate = opts?.gate ?? 'OK';
  const change = opts?.change ?? 'stable';

  const events: Entry[] = [
    {
      version: 1, seq: 1, utc: new Date(startMs).toISOString(), shiftId: id, mode,
      type: 'scheduled', status: 'active', fence: 1, taskId: null, runId: null, attempt: null,
      correlationId: `${id}:1`, agent: 'coordinator', step: 'scheduled', durationMs: null,
      poll: null, stage: null, queueDepth: 0, evidence: 'shift_events:1',
    },
  ];
  let seq = 2;
  let pollNum = 0;

  // Poll 1 (confirmed)
  pollNum++;
  events.push({
    version: 1, seq, utc: new Date(startMs + 60_000).toISOString(), shiftId: id, mode,
    type: 'poll', status: 'active', fence: 1, taskId: null, runId: null, attempt: null,
    correlationId: `${id}:${seq}`, agent: 'coordinator', step: 'poll', durationMs: null,
    poll: null, stage: null, queueDepth: 0, evidence: `shift_events:${seq}`,
  });
  seq++;
  events.push({
    version: 1, seq, utc: new Date(startMs + 65_000).toISOString(), shiftId: id, mode,
    type: 'idle', status: 'active', fence: 1, taskId: null, runId: null, attempt: null,
    correlationId: `${id}:${seq}`, agent: 'coordinator', step: 'idle', durationMs: 5000,
    poll: {
      eligible: 0, skipped: 0,
      observation: {
        analysisId: 'analysis-1', total: 0, gate: 'OK', eligible: 0, issuesDigest: digest,
        poll: pollNum, workflow: 'wf-1', checkpoint: 'chk-1', scoutMs: 120, verifierMs: 80, change: 'baseline',
      },
    },
    stage: null, queueDepth: 0, evidence: `shift_events:${seq}`,
  });
  seq++;

  if (opts?.unconfirmedPoll) {
    pollNum++;
    events.push({
      version: 1, seq, utc: new Date(startMs + 360_000).toISOString(), shiftId: id, mode,
      type: 'poll', status: 'active', fence: 1, taskId: null, runId: null, attempt: null,
      correlationId: `${id}:${seq}`, agent: 'coordinator', step: 'poll', durationMs: null,
      poll: null, stage: null, queueDepth: 0, evidence: `shift_events:${seq}`,
    });
    seq++;
    // Next poll interrupts the pending poll -> poll 2 is unconfirmed!
  }

  pollNum++;
  const finalTime = startMs + 65_000 + spanMs;
  events.push({
    version: 1, seq, utc: new Date(finalTime - 5000).toISOString(), shiftId: id, mode,
    type: 'poll', status: 'active', fence: 1, taskId: null, runId: null, attempt: null,
    correlationId: `${id}:${seq}`, agent: 'coordinator', step: 'poll', durationMs: null,
    poll: null, stage: null, queueDepth: 0, evidence: `shift_events:${seq}`,
  });
  seq++;
  const lastObs = {
    analysisId: 'analysis-last', total: gate === 'ERROR' ? 1 : 0, gate, eligible: 0, issuesDigest: digest,
    poll: pollNum, workflow: 'wf-last', checkpoint: 'chk-last', scoutMs: 150, verifierMs: 90, change,
  };
  events.push({
    version: 1, seq, utc: new Date(finalTime).toISOString(), shiftId: id, mode,
    type: 'idle', status: opts?.cleanExit ? 'deadline' : 'active', fence: 1, taskId: null, runId: null, attempt: null,
    correlationId: `${id}:${seq}`, agent: 'coordinator', step: 'idle', durationMs: 5000,
    poll: { eligible: 0, skipped: 0, observation: lastObs },
    stage: null, queueDepth: 0, evidence: `shift_events:${seq}`,
  });

  return {
    report: {
      id, mode, status: opts?.cleanExit ? 'deadline' : 'active', pauseRequested: false,
      scheduledUtc: new Date(startMs).toISOString(),
      startedUtc: new Date(startMs + 60_000).toISOString(),
      endedUtc: opts?.cleanExit ? new Date(finalTime).toISOString() : null,
      observedThroughUtc: new Date(finalTime).toISOString(),
      runtimeMs: spanMs, repository: 'Chetantupe0303/graveyard-shift', base: baseSha,
      tasks: [], metrics: {
        queueDepth: 0, locallyVerified: 0, failedTasks: 0, latestEligible: 0, skippedAtAdmission: 0,
        rejected: 0, retries: 0, backoffs: 0, recoveries: 0, resumed: 0, polls: pollNum, idlePolls: 2,
        worker: opts?.cleanExit ? 'inactive' : 'healthy', verificationLatencyMs: [], verificationFailures: 0,
      },
      issuesAdmitted: 0, skipped: [], blocked: [], remainingDebt: [], verificationFailures: [],
      pullRequestsCreated: [], qualityGate: null, verifiedDeliveries: 0,
      estimatedMinutesSaved: null, measuredCostMicros: opts?.costMicros ?? null, measuredTokens: null,
      watch: {
        coordinator: baseSha, latest: lastObs, completed: 2, unconfirmed: opts?.unconfirmedPoll ? 1 : 0,
        longestObservedSpanMs: spanMs, cleanExit: opts?.cleanExit ?? false,
        regressions: change === 'regression' ? 1 : 0, failedGates: gate === 'ERROR' ? 1 : 0,
        changed: change === 'changed' ? 1 : 0,
      },
      reserved: { requests: 0, tokens: 0, costMicros: 0 },
      evidence: `/shifts/${id}/events.jsonl`,
    },
    events,
    failures: 0,
    due: startMs + scheduledMs,
    policy: {
      repository: 'Chetantupe0303/graveyard-shift', base: baseSha, mode: 'continuous',
      runtimeMs: scheduledMs, pollMs, maxPolls: 90, maxTasks: 1, concurrency: 1, maxAttempts: 1,
      maxFailures: 3, budget: { requests: 0, tokens: 0, costMicros: 0 },
    },
  };
}

describe('orbitMath geometry and formatting', () => {
  it('computes polar coordinates and SVG arc paths cleanly', () => {
    const top = polar(100, 100, 50, 270);
    expect(top.x).toBeCloseTo(100);
    expect(top.y).toBeCloseTo(50);
    expect(arcPath(100, 100, 50, 180, 180)).toBe('');
    expect(arcPath(100, 100, 50, 150, 390)).toContain('A 50 50 0 1 1');
  });

  it('formats runtimes, compact durations, date ranges, and truthful cost displays', () => {
    expect(formatRuntime(0)).toBe('0h 00m 00s');
    expect(formatRuntime(6 * 3600_000 + 39 * 60_000 + 29_000)).toBe('6h 39m 29s');
    expect(formatDurationCompact(7 * 3600_000)).toBe('7h');
    expect(formatDurationCompact(2.5 * 3600_000)).toBe('2.5h');
    expect(formatDurationCompact(5 * 60_000)).toBe('5m');
    expect(formatDurationCompact(19_000)).toBe('19s');
    expect(stamp(null)).toBe('Not observed');
    expect(shiftWindow('2026-12-20T16:30:00Z', 25200000)).toBe('20 Dec, 10:00 PM – 21 Dec, 5:00 AM IST');
    expect(stamp('2026-12-20T18:30:00.079Z')).toBe('21 Dec, 12:00:00.079 AM IST');
    expect(stamp('2026-11-30T22:00:00Z')).toBe('1 Dec, 3:30:00.000 AM IST');
    expect(archiveTime('Before resume')).toBe('Before resume');
    expect(archiveTime('15:17:52.143')).toBe('8:47:52.143 PM IST');
    expect(formatCostDisplay(null, 0)).toEqual({ value: 'Unknown', note: 'Measured cost · $0 cap' });
    expect(formatCostDisplay(null)).toEqual({ value: 'Unknown', note: 'Measured cost unavailable' });
    expect(formatCostDisplay(0)).toEqual({ value: '$0', note: 'Measured model cost' });
    expect(formatCostDisplay(42)).toEqual({ value: '42 µu', note: 'Measured cost (µunits)' });
  });
});

describe('analyzeWatchTimeline and buildEvidenceMatrix', () => {
  it('marks unconfirmed polls as coral failures and accurately places the 6h minimum marker', () => {
    const shift = makeWatchShift({ unconfirmedPoll: 2, cleanExit: false });
    const tl = analyzeWatchTimeline(shift);
    expect(tl.isWatch).toBe(true);
    expect(tl.qualification).toBe('pending');
    expect(tl.sixHourMarker).not.toBeNull();
    expect(tl.sixHourMarker?.reached).toBe(true);
    expect(tl.points.some(p => p.kind === 'failure' && p.unconfirmed && p.label.includes('Poll 2'))).toBe(true);
    expect(tl.points.map(p => p.pollNumber)).toEqual([1,2,3]);
    expect(tl.points.map(p => p.checkpoint)).toEqual(['chk-1', undefined, 'chk-last']);
    expect(tl.timeTicks.map(t => t.label)).toEqual(['10 PM','11 PM','12 AM','1 AM','2 AM','3 AM','4 AM','5 AM']);
    const missed = shift.events[3]!;
    shift.events.splice(4, 0, { ...missed, seq: 99, type: 'backoff' });
    const withDelay = analyzeWatchTimeline(shift);
    expect(withDelay.points).toHaveLength(3);
    expect(withDelay.points[1]?.backoff?.seq).toBe(99);
    expect(withDelay.points[1]?.utc).toBe(missed.utc);
  });

  it('never infers activity from a simulated, stale, closed or unleased snapshot', () => {
    const { report } = makeWatchShift();
    expect(shiftState(report)).toBe('Live');
    expect(shiftState(report, true)).toBe('Stale snapshot');
    expect(shiftState({ ...report, mode: 'simulated' })).toBe('Simulated');
    expect(shiftState({ ...report, metrics: { ...report.metrics, worker: 'inactive' } })).toBe('Recorded');
    expect(isLiveShift({ ...report, endedUtc: report.observedThroughUtc })).toBe(false);
    expect(isLiveShift({ ...report, status: 'deadline' })).toBe(false);
  });

  it('coasts at low gravity, preserves momentum and reflects off viewport edges', () => {
    expect(position(0)).toEqual({x:686, y:210});
    const body = { x: 30, y: 30, vx: -200, vy: -150, turn: 0, bearing: 0 };
    coast(body, 0.03, 390, 844);
    expect(body.x).toBe(29);
    expect(body.vx).toBeGreaterThan(150);
    expect(body.vy).toBeGreaterThan(100);
    for (let i = 0; i < 600; i++) coast(body, 1/60, 390, 844);
    expect(Math.hypot(body.vx, body.vy)).toBeCloseTo(58, 0);
    expect(body.x).toBeLessThanOrEqual(361);
    expect(body.y).toBeLessThanOrEqual(815);
  });

  it('breaks the single track at unconfirmed polls, fence changes, backoff and missed cadence', () => {
    const intact = analyzeWatchTimeline(makeWatchShift({ spanMs: 300000 }));
    const changed = makeWatchShift({ spanMs: 300000 });
    changed.events.at(-1)!.fence++;
    const paused = makeWatchShift({ spanMs: 300000 });
    paused.events.splice(3, 0, { ...paused.events[2]!, type: 'backoff', seq: 24, poll: null });
    expect(segments(intact.points)).toContain(' A');
    for (const data of [changed, paused, makeWatchShift({ spanMs: 600000 }), makeWatchShift({ spanMs: 450000, unconfirmedPoll: 2 })]) {
      expect(segments(analyzeWatchTimeline(data).points)).toBe('');
    }
    expect(formatRuntime(23969079)).toBe('6h 39m 29.079s');
    const simulated = makeWatchShift({ mode: 'simulated' });
    expect(buildHackathonChecklist(simulated, undefined).official.find(row => row.id === 'omega')?.status).toBe('pending');
    expect(buildMissionStatus(sample().value, fixtureArchive(), true).find(row => row.id === 'sonar')?.value).toBe('Unknown');
  });

  it('does not infer unattended operation from six hours of clean live telemetry', () => {
    const observed = makeWatchShift({ mode: 'live', cleanExit: true, spanMs: SIX_HOURS_MS + 1000, gate: 'OK' });
    expect(analyzeWatchTimeline(observed).qualification).toBe('pending');
    const checklist = buildHackathonChecklist(observed, fixtureArchive());
    expect(checklist.official.find(c => c.id === 'six-hour')?.status).toBe('pending');
    expect(buildMissionStatus(observed, undefined, true).find(row => row.id === 'recovery')?.value).toBe('Pending');

    const failed = makeWatchShift({ mode: 'live', cleanExit: true, spanMs: SIX_HOURS_MS + 1000, gate: 'ERROR', change: 'regression' });
    expect(analyzeWatchTimeline(failed).qualification).toBe('pending');
    expect(analyzeWatchTimeline(failed).points.some(p => p.outcome === 'Gate ERROR')).toBe(true);

    const recovered = makeWatchShift({ mode: 'live', cleanExit: false, spanMs: 120_000, change: 'recovered', scheduledMs: 600_000 });
    expect(analyzeWatchTimeline(recovered).sixHourMarker).toBeNull();
    expect(analyzeWatchTimeline(recovered).points.some(p => p.kind === 'recovery')).toBe(true);
  });

  it('uses only the attested subset of the reviewed confirmations, not the entire observed span', () => {
    const rows = readFileSync('docs/evidence/nightguard-2026-12-21-097ea73f-run-log.csv', 'utf8')
      .trimEnd().split('\n').slice(1).map(row => row.split(','));
    const data = makeWatchShift({ cleanExit: true });
    const r = data.report;
    const w = r.watch!;
    r.id = rows[0]![0]!;
    const throughUtc = rows.at(-1)![6]!;
    r.observedThroughUtc = throughUtc;
    w.longestObservedSpanMs = Date.parse(throughUtc) - Date.parse(rows[0]![6]!);
    w.completed = rows.length;
    r.metrics.polls = rows.length;
    const idle = data.events[2]!;
    data.events = rows.map((row, i) => ({ ...idle, shiftId: r.id, seq: i + 1, utc: row[6]!,
      poll: { ...idle.poll!, observation: { ...idle.poll!.observation!, poll: Number(row[1]) } } }));
    const identity = { ...foundation, id: r.id };
    r.base = identity.base;
    w.coordinator = 'c4acebaedd4742b07622d6517994dcdf8bba4468';
    const receipts = rows.map(row => ({ poll: Number(row[1]), start: row[2]!, confirmed: row[6]!,
      workflow: row[13]!, checkpoint: row[14]! }));
    const window = matchAttestation(identity, w.coordinator, receipts);
    expect(window).toEqual({ shiftId: r.id, fromUtc: rows[4]![6], throughUtc });
    expect(matchAttestation({ ...identity, id: randomUUID() }, w.coordinator, receipts)).toBeUndefined();
    expect(matchAttestation(identity, 'f'.repeat(40), receipts)).toBeUndefined();
    expect(matchAttestation(identity, w.coordinator, receipts.slice(1))).toBeUndefined();
    for (const field of ['start', 'confirmed', 'workflow', 'checkpoint', 'poll']) {
      const altered = receipts.with(12, { ...receipts[12]!, [field]: 'changed' });
      expect(matchAttestation(identity, w.coordinator, altered)).toBeUndefined();
    }
    data.attestation = window!;
    expect(attestedRuntime(data)).toBe(23_564_302);
    expect(analyzeWatchTimeline(data).qualification).toBe('attested');
    const row = buildHackathonChecklist(data, undefined).official.find(c => c.id === 'six-hour')!;
    expect(row.status).toBe('demonstrated');
    expect(row.note).toContain('6h 54m 15.761s observed. 6h 32m 44.302s unattended (operator-attested)');
    expect(row.note).toContain('Windows Security log unavailable. Organizer acceptance pending.');
    expect(buildMissionStatus(data, undefined, true).find(item => item.id === 'recovery')?.value).toBe('Operator-attested');
    for (const change of [{ shiftId: randomUUID() }, { fromUtc: rows[5]![2]! }, { throughUtc: rows[76]![6]! }, { fromUtc: throughUtc }]) {
      expect(attestedRuntime({ ...data, attestation: { ...data.attestation, ...change } })).toBeNull();
    }
    for (const change of [{ cleanExit: false }, { failedGates: 1 }, { unconfirmed: 1 }]) {
      expect(attestedRuntime({ ...data, report: { ...r, watch: { ...w, ...change } } })).toBeNull();
    }
    expect(attestedRuntime({ ...data, report: { ...r, mode: 'simulated' } })).toBeNull();
    r.metrics.recoveries++;
    expect(attestedRuntime(data)).toBeNull();
  });

  it('handles non-watch shifts and historical archive timelines without fabricating data', () => {
    const repairSample = sample('blocked');
    const shiftTl = analyzeWatchTimeline(repairSample.value);
    expect(shiftTl.source).toBe('shift');
    expect(shiftTl.isWatch).toBe(false);
    expect(shiftTl.qualification).toBe('simulated');
    expect(shiftTl.sixHourMarker).toBeNull();
    expect(shiftTl.points.some(p => p.kind === 'failure')).toBe(true);

    const archTl = analyzeArchiveTimeline(fixtureArchive());
    expect(archTl.source).toBe('archive');
    expect(archTl.qualification).toBe('historical');
    expect(archTl.points.length).toBe(9); // 8 handoffs + 1 scan checkpoint
  });

  it('builds 5-row Mission Status, compresses repetitive polling events, and splits Hackathon checklist', () => {
    const watchShift = makeWatchShift({ unconfirmedPoll: 2, cleanExit: false });
    const mission = buildMissionStatus(watchShift, fixtureArchive(), true);
    expect(mission).toHaveLength(5);
    expect(mission.find(r => r.id === 'recovery')?.tone).toBe('coral');

    const emptyMission = buildMissionStatus(undefined, undefined, false);
    expect(emptyMission).toHaveLength(5);
    expect(emptyMission.find(r => r.id === 'repo')?.value).toBe('Unavailable');

    const archMission = buildMissionStatus(undefined, fixtureArchive(), true);
    expect(archMission.find(r => r.id === 'sonar')?.value).toBe('OK');

    const checklist = buildHackathonChecklist(watchShift, fixtureArchive());
    expect(checklist.official.length).toBeGreaterThanOrEqual(6);
    expect(checklist.safeguards.length).toBeGreaterThanOrEqual(4);
    expect(checklist.official.find(c => c.id === 'six-hour')?.status).toBe('pending');

    // Compress consecutive routine active polls into expandable groups
    const repairSample = sample('active').value;
    const grouped = groupEvents(repairSample.events);
    expect(grouped.some(g => g.kind === 'group' && g.count > 1)).toBe(true);
    expect(grouped.some(g => g.kind === 'single' && g.significant)).toBe(true);
  });
});
