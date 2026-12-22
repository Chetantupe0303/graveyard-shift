import { clock } from './clock.js';
import type { Archive, Entry, Watch } from './contracts.js';

export const SIX_HOURS_MS = 21_600_000;
export const ARC_START_DEG = 148;
export const ARC_END_DEG = 392;
export const ARC_SWEEP_DEG = ARC_END_DEG - ARC_START_DEG;

export type MarkerKind = 'observation' | 'checkpoint' | 'handoff' | 'recovery' | 'failure';
export type EvidenceStatus = 'verified' | 'demonstrated' | 'pending' | 'unavailable';

export type OrbitPoint = {
  id: string;
  seq: number;
  utc: string;
  ms: number;
  fraction: number;
  angleDeg: number;
  kind: MarkerKind;
  backoff?: Entry;
  label: string;
  outcome: string;
  agent: string;
  step: string;
  durationMs: number | null;
  pollNumber: number | null;
  unconfirmed: boolean;
  startsSegment?: boolean;
  entry?: Entry;
  receipt?: string;
  gate?: 'OK' | 'ERROR';
  checkpoint?: string;
  workflow?: string;
  analysisId?: string;
  unresolved?: number;
  change?: string;
};

export type TimeTick = {
  label: string;
  fraction: number;
  angleDeg: number;
};

export type OrbitTimeline = {
  source: 'watch' | 'shift' | 'archive';
  windowStartMs: number;
  windowEndMs: number;
  windowSpanMs: number;
  confirmedStartMs: number | null;
  confirmedEndMs: number | null;
  confirmedSpanMs: number;
  scheduledMs: number;
  progressFraction: number;
  sixHourMarker: {
    fraction: number;
    angleDeg: number;
    targetMs: number;
    reached: boolean;
  } | null;
  points: OrbitPoint[];
  timeTicks: TimeTick[];
  isWatch: boolean;
  isLive: boolean;
  isSimulated: boolean;
  qualification: 'attested' | 'pending' | 'simulated' | 'historical' | 'unqualified';
};

export type EvidenceDestination =
  | { tab: 'tonight' }
  | { tab: 'proof'; section?: 'repair' | 'recovery' | 'vault' }
  | { tab: 'morning' }
  | { tab: 'settings' }
  | { tab: 'judge' };

export type EvidenceItem = {
  id: string;
  title: string;
  status: EvidenceStatus;
  badge: string;
  summary: string;
  details: string[];
  caveat: string;
  receipts: [string, string][];
  destination?: EvidenceDestination;
  actionLabel?: string;
  external?: { label: string; url: string }[];
};

export function polar(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

export function arcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const clampedEnd = Math.max(startDeg, Math.min(endDeg, startDeg + 359.99));
  if (clampedEnd - startDeg < 0.05) return '';
  const start = polar(cx, cy, r, startDeg);
  const end = polar(cx, cy, r, clampedEnd);
  const large = clampedEnd - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function formatRuntime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const fraction = ms % 1000 ? `.${String(ms % 1000).padStart(3, '0')}` : '';
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}${fraction}s`;
}

export function formatDurationCompact(ms: number): string {
  if (ms >= 3600000) {
    const h = ms / 3600000;
    return Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`;
  }
  if (ms >= 60000) return `${Math.round(ms / 60000)}m`;
  return `${Math.round(ms / 1000)}s`;
}

export function formatCostDisplay(costMicros: number | null, budgetMicros?: number): { value: string; note: string } {
  if (costMicros === null) {
    if (budgetMicros === 0) return { value: 'Unknown', note: 'Measured cost · $0 cap' };
    return { value: 'Unknown', note: 'Measured cost unavailable' };
  }
  if (costMicros === 0) return { value: '$0', note: 'Measured model cost' };
  return { value: `${costMicros} µu`, note: 'Measured cost (µunits)' };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function buildTicks(windowStartMs: number, windowSpanMs: number): TimeTick[] {
  const ticks: TimeTick[] = [];
  const count = Math.min(6, Math.max(1, Math.floor(windowSpanMs / 60000)));
  const hourMs = 3_600_000;
  if (windowSpanMs >= hourMs * 2) {
    const stepMs = windowSpanMs > hourMs * 10 ? hourMs * 2 : hourMs;
    // Anchor to the scheduled local start, not a whole hour in UTC.
    for (let t = windowStartMs; t <= windowStartMs + windowSpanMs; t += stepMs) {
      const fraction = clamp01((t - windowStartMs) / windowSpanMs);
      ticks.push({ label: clock(t).replace(':00 ', ' '), fraction, angleDeg: ARC_START_DEG + fraction * ARC_SWEEP_DEG });
    }
    if (ticks.length >= 3) return ticks;
    ticks.length = 0;
  }
  for (let i = 0; i <= count; i++) {
    const fraction = i / count;
    const t = windowStartMs + fraction * windowSpanMs;
    const label = clock(t, windowSpanMs < 60000 ? 'second' : 'minute');
    ticks.push({ label, fraction, angleDeg: ARC_START_DEG + fraction * ARC_SWEEP_DEG });
  }
  return ticks;
}

export function isLiveShift(r: Watch['report']) {
  return r.mode === 'live' && r.status === 'active' && r.endedUtc === null && r.metrics.worker === 'healthy';
}

export function shiftState(r: Watch['report'], stale = false) {
  if (r.status !== 'active') return r.status.replaceAll('_', ' ');
  if (stale) return 'Stale snapshot';
  if (r.mode === 'simulated') return 'Simulated';
  return isLiveShift(r) ? 'Live' : 'Recorded';
}

export const attestationLimit = 'Windows Security log unavailable. Organizer acceptance pending.';

export function attestedRuntime(data: Watch | undefined) {
  if (!data?.attestation) return null;
  const { report: r, attestation, events } = data;
  const w = r.watch;
  if (attestation.shiftId !== r.id || r.mode !== 'live' || r.status !== 'deadline' || !w?.cleanExit ||
      w.failedGates || w.unconfirmed || r.metrics.resumed || r.metrics.recoveries ||
      attestation.throughUtc !== r.observedThroughUtc) return null;
  const span = Date.parse(attestation.throughUtc) - Date.parse(attestation.fromUtc);
  if (!(span >= SIX_HOURS_MS && span <= w.longestObservedSpanMs)) return null;
  const confirmed = (utc: string) => events.some(e => e.utc === utc && e.type === 'idle' && e.poll?.observation);
  return confirmed(attestation.fromUtc) && confirmed(attestation.throughUtc) ? span : null;
}

export function analyzeWatchTimeline(data: Watch): OrbitTimeline {
  const { report: r, events, policy } = data;
  const isWatch = Boolean(r.watch);
  const isSimulated = r.mode === 'simulated';
  const isLive = isLiveShift(r);

  const startMs = Date.parse(r.scheduledUtc);
  const lastEventMs = Date.parse(events.at(-1)!.utc);
  const scheduledMs = Math.max(policy.runtimeMs, 1000);
  const windowSpanMs = Math.max(scheduledMs, lastEventMs - startMs, 1000);
  const windowEndMs = startMs + windowSpanMs;

  // Match observations.ts continuous-span & unconfirmed-poll semantics faithfully.
  const unconfirmedSeqs = new Map<number, number>();
  const starts = new Set<number>();
  let pendingSeq: number | undefined;
  let pendingPoll = 0;
  let attempt = 0;
  let spanStart: number | undefined;
  let spanEnd: number | undefined;
  let lastConfirmedMs: number | undefined;
  let bestStart: number | null = null;
  let bestEnd: number | null = null;
  let bestDuration = 0;
  let previous = events[0];

  for (const e of events) {
    const time = Date.parse(e.utc);
    if (
      e.type === 'resumed' || e.type === 'paused' || e.type === 'backoff' ||
      previous?.fence !== e.fence || (pendingSeq !== undefined && e.type === 'poll')
    ) {
      if (pendingSeq !== undefined) unconfirmedSeqs.set(pendingSeq, pendingPoll);
      pendingSeq = undefined;
      spanStart = undefined;
    }
    if (e.type === 'poll') {
      attempt++;
      pendingSeq = e.seq;
      pendingPoll = attempt;
    }
    if (e.type === 'idle' || e.type === 'queued') {
      if (pendingSeq !== undefined && e.poll) {
        if (isWatch && lastConfirmedMs !== undefined && time - lastConfirmedMs >= policy.pollMs * 2) {
          spanStart = undefined;
        }
        if (spanStart === undefined) starts.add(e.seq);
        spanStart ??= time;
        spanEnd = time;
        lastConfirmedMs = time;
        if (spanEnd - spanStart >= bestDuration) {
          bestDuration = spanEnd - spanStart;
          bestStart = spanStart;
          bestEnd = spanEnd;
        }
        pendingSeq = undefined;
      }
    }
    previous = e;
  }
  if (pendingSeq !== undefined && isWatch) unconfirmedSeqs.set(pendingSeq, pendingPoll);

  const confirmedSpanMs = r.watch ? r.watch.longestObservedSpanMs : r.runtimeMs;
  const confirmedStartMs = bestStart ?? (r.startedUtc ? Date.parse(r.startedUtc) : null);
  const confirmedEndMs = bestEnd ?? (r.observedThroughUtc ? Date.parse(r.observedThroughUtc) : null);

  let sixHourMarker: OrbitTimeline['sixHourMarker'] = null;
  const sixHourBase = bestStart ?? startMs;
  const targetMs = sixHourBase + SIX_HOURS_MS;
  if (isWatch && (scheduledMs >= SIX_HOURS_MS || confirmedSpanMs >= SIX_HOURS_MS)) {
    const fraction = clamp01((targetMs - startMs) / windowSpanMs);
    sixHourMarker = {
      fraction,
      angleDeg: ARC_START_DEG + fraction * ARC_SWEEP_DEG,
      targetMs,
      reached: confirmedSpanMs >= SIX_HOURS_MS,
    };
  }

  const points: OrbitPoint[] = [];
  for (const e of events) {
    const ms = Date.parse(e.utc);
    const fraction = clamp01((ms - startMs) / windowSpanMs);
    const angleDeg = ARC_START_DEG + fraction * ARC_SWEEP_DEG;
    const obs = e.poll?.observation;
    const isUnconfirmed = unconfirmedSeqs.has(e.seq);

    if (isWatch) {
      if (isUnconfirmed) {
        const pollNum = unconfirmedSeqs.get(e.seq) ?? null;
        points.push({
          id: `evt-${e.seq}`, seq: e.seq, utc: e.utc, ms, fraction, angleDeg,
          kind: 'failure',
          label: pollNum ? `Poll ${pollNum} · unconfirmed` : 'Unconfirmed poll',
          outcome: isLive && e === events.at(-1) ? 'Awaiting receipt' : 'Unconfirmed', agent: e.agent, step: e.step, durationMs: e.durationMs,
          pollNumber: pollNum, unconfirmed: true, entry: e,
        });
      } else if (obs) {
        const isFailure = obs.gate === 'ERROR' || obs.change === 'regression';
        const isRecovery = obs.change === 'recovered';
        const kind: MarkerKind = isFailure ? 'failure' : isRecovery ? 'recovery' : 'observation';
        points.push({
          id: `evt-${e.seq}`, seq: e.seq, utc: e.utc, ms, fraction, angleDeg,
          kind,
          label: `Poll ${obs.poll} · ${obs.gate === 'ERROR' ? 'gate ERROR' : obs.change}`,
          outcome: obs.gate === 'ERROR' ? 'Gate ERROR' : obs.change === 'regression' ? 'Regression' : obs.change === 'recovered' ? 'Recovered' : 'Confirmed',
          agent: e.agent, step: e.step, durationMs: obs.scoutMs + obs.verifierMs,
          pollNumber: obs.poll, unconfirmed: false, entry: e,
          gate: obs.gate, checkpoint: obs.checkpoint, workflow: obs.workflow,
          analysisId: obs.analysisId, unresolved: obs.total, change: obs.change, startsSegment: starts.has(e.seq),
        });
        // The receipt is part of its observation, not another timestamp.
      } else if (e.type === 'resumed' || e.type === 'paused' || e.type === 'backoff' || e.status === 'blocked' || e.status === 'circuit_open') {
        const attempt = points.at(-1);
        if (e.type === 'backoff' && attempt?.unconfirmed && !attempt.backoff) {
          attempt.backoff = e;
          continue;
        }
        const isFail = e.status === 'blocked' || e.status === 'circuit_open' || e.type === 'backoff';
        points.push({
          id: `evt-${e.seq}`, seq: e.seq, utc: e.utc, ms, fraction, angleDeg,
          kind: isFail ? 'failure' : e.type === 'resumed' ? 'recovery' : 'handoff',
          label: `${e.type.replaceAll('_', ' ')}`,
          outcome: isFail ? 'Attention required' : e.type === 'paused' ? 'Paused' : 'Resumed',
          agent: e.agent, step: e.step, durationMs: e.durationMs,
          pollNumber: null, unconfirmed: false, entry: e,
        });
      }
      continue;
    }

    // Non-watch (repair/local coordinator shift)
    if (e.type === 'role') {
      const isFail = e.stage === 'BLOCKED' || e.stage === 'FAILED';
      points.push({
        id: `evt-${e.seq}`, seq: e.seq, utc: e.utc, ms, fraction, angleDeg,
        kind: isFail ? 'failure' : 'handoff',
        label: `${e.agent} · ${e.stage ?? e.step}`,
        outcome: e.stage ?? 'Role step', agent: e.agent, step: e.step,
        durationMs: e.durationMs, pollNumber: null, unconfirmed: false, entry: e,
      });
    } else if (e.type === 'resumed') {
      points.push({
        id: `evt-${e.seq}`, seq: e.seq, utc: e.utc, ms, fraction, angleDeg,
        kind: 'recovery',
        label: 'Shift resumed', outcome: 'Resumed', agent: e.agent, step: e.step,
        durationMs: e.durationMs, pollNumber: null, unconfirmed: false, entry: e,
      });
    } else if (e.status === 'blocked' || e.status === 'circuit_open' || e.type === 'backoff' || e.type === 'rejected') {
      points.push({
        id: `evt-${e.seq}`, seq: e.seq, utc: e.utc, ms, fraction, angleDeg,
        kind: 'failure',
        label: `${e.agent} · ${e.type}`, outcome: e.status === 'active' ? 'Attention required' : e.status, agent: e.agent, step: e.step,
        durationMs: e.durationMs, pollNumber: null, unconfirmed: false, entry: e,
      });
    } else if (e.type === 'scheduled' || e.type === 'poll' || e.type === 'queued' || e.type === 'idle' || e.type === 'deadline' || e.type === 'drained' || e.type === 'paused') {
      points.push({
        id: `evt-${e.seq}`, seq: e.seq, utc: e.utc, ms, fraction, angleDeg,
        kind: e.type === 'scheduled' || e.type === 'deadline' || e.type === 'drained' ? 'checkpoint' : 'observation',
            label: `${e.agent} · ${e.step}`, outcome: e.status === 'active' ? 'In progress at event' : e.status, agent: e.agent, step: e.step,
        durationMs: e.durationMs, pollNumber: null, unconfirmed: false, entry: e,
      });
    }
  }

  let qualification: OrbitTimeline['qualification'] = 'unqualified';
  if (isSimulated) qualification = 'simulated';
  else if (isWatch) qualification = attestedRuntime(data) === null ? 'pending' : 'attested';

  const progressEndMs = confirmedEndMs ?? lastEventMs;
  const progressFraction = clamp01((progressEndMs - startMs) / windowSpanMs);

  return {
    source: isWatch ? 'watch' : 'shift',
    windowStartMs: startMs,
    windowEndMs,
    windowSpanMs,
    confirmedStartMs,
    confirmedEndMs,
    confirmedSpanMs,
    scheduledMs,
    progressFraction,
    sixHourMarker,
    points,
    timeTicks: buildTicks(startMs, windowSpanMs),
    isWatch,
    isLive,
    isSimulated,
    qualification,
  };
}

export function analyzeArchiveTimeline(archive: Archive): OrbitTimeline {
  const datePrefix = '2026-12-18T';
  const entries = archive.handoffs.map((h, i) => {
    const utc = `${datePrefix}${h.time}Z`;
    return { h, utc, ms: Date.parse(utc), seq: i + 1 };
  });
  const startMs = entries[0]!.ms;
  const scanUtc = `${datePrefix}${archive.team.scan}Z`;
  const scanMs = Date.parse(scanUtc);
  const lastMs = Math.max(entries.at(-1)!.ms, scanMs);
  const spanMs = Math.max(lastMs - startMs, 60_000);

  const points: OrbitPoint[] = entries.map(({ h, utc, ms, seq }) => {
    const fraction = clamp01((ms - startMs) / spanMs);
    return {
      id: `arch-${h.process}`,
      seq,
      utc,
      ms,
      fraction,
      angleDeg: ARC_START_DEG + fraction * ARC_SWEEP_DEG,
      kind: 'handoff',
      label: `${h.role} · ${h.stage}`,
      outcome: h.stage,
      agent: h.role,
      step: h.stage,
      durationMs: null,
      pollNumber: null,
      unconfirmed: false,
      receipt: `agent_process_${h.process}`,
    };
  });

  const scanFraction = clamp01((scanMs - startMs) / spanMs);
  points.push({
    id: `arch-scan-${archive.team.pr}`,
    seq: points.length + 1,
    utc: scanUtc,
    ms: scanMs,
    fraction: scanFraction,
    angleDeg: ARC_START_DEG + scanFraction * ARC_SWEEP_DEG,
    kind: 'checkpoint',
    label: `SonarQube · draft #${archive.team.pr} ${archive.team.gate}`,
    outcome: `${archive.team.gate} · ${archive.team.resolution}`,
    agent: 'sonarqube',
    step: 'quality_gate',
    durationMs: null,
    pollNumber: null,
    unconfirmed: false,
    gate: archive.team.gate,
    receipt: archive.team.sha,
  });

  return {
    source: 'archive',
    windowStartMs: startMs,
    windowEndMs: lastMs,
    windowSpanMs: spanMs,
    confirmedStartMs: startMs,
    confirmedEndMs: lastMs,
    confirmedSpanMs: spanMs,
    scheduledMs: spanMs,
    progressFraction: 1,
    sixHourMarker: null,
    points,
    timeTicks: buildTicks(startMs, spanMs),
    isWatch: false,
    isLive: false,
    isSimulated: false,
    qualification: 'historical',
  };
}

export type MissionStatusRow = {
  id: 'repo' | 'omega' | 'sonar' | 'duration' | 'recovery';
  title: string;
  value: string;
  detail: string;
  tone: 'mint' | 'amber' | 'coral' | 'muted';
  destination: EvidenceDestination;
};

export function buildMissionStatus(
  data: Watch | undefined,
  history: Archive | undefined,
  ready: boolean,
): MissionStatusRow[] {
  const r = data?.report;
  const w = r?.watch;
  const repoTone: MissionStatusRow['tone'] = !ready && !r ? 'amber' : w?.regressions ? 'coral' : 'muted';
  const unattended = attestedRuntime(data);

  return [
    {
      id: 'repo',
      title: 'Repository',
      value: r ? r.repository.split('/')[1] ?? r.repository : history ? 'nightguard-demo' : 'Unavailable',
      detail: w?.latest
        ? `${w.latest.total} unresolved · ${w.regressions} regressions`
        : r
          ? `${r.remainingDebt.length} tracked · ${r.base.slice(0, 7)}`
          : history
            ? `Historical · ${history.rule}`
            : 'No ledger or archive loaded',
      tone: repoTone,
      destination: { tab: 'settings' },
    },
    {
      id: 'omega',
      title: 'Omega workflow',
      value: w && data ? `${new Set(data.events.flatMap(e => e.poll?.observation?.workflow ?? [])).size} verified` : r ? `${r.metrics.polls} poll${r.metrics.polls === 1 ? '' : 's'}` : history ? `${history.handoffs.length} handoffs` : 'Unavailable',
      detail: w ? `${w.completed} confirmed · ${w.unconfirmed} unconfirmed` : r ? `Tasks admitted: ${r.issuesAdmitted}` : history ? '5-role repair (historical)' : 'No workflow telemetry',
      tone: w && w.completed > 0 ? 'mint' : history || r ? 'mint' : 'muted',
      destination: r ? { tab: 'morning' } : { tab: 'proof', section: 'repair' },
    },
    {
      id: 'sonar',
      title: 'SonarQube gate',
      value: w?.latest?.gate ?? (!r && history ? history.team.gate : 'Unknown'),
      detail: w?.latest
        ? `Shift reading · ${w.failedGates} failed gates`
        : !r && history
          ? `Draft #${history.team.pr} · CE proof missing`
          : 'No gate reading',
      tone: w?.latest?.gate === 'ERROR' ? 'coral' : w?.latest?.gate === 'OK' ? 'mint' : history ? 'amber' : 'muted',
      destination: r ? { tab: 'morning' } : { tab: 'proof', section: 'repair' },
    },
    {
      id: 'duration',
      title: w ? 'Scheduled window' : 'Observed runtime',
      value: w && data ? formatDurationCompact(data.policy.runtimeMs) : r ? formatRuntime(r.runtimeMs) : 'Not active',
      detail: w && data ? `${formatDurationCompact(data.policy.pollMs)} cadence · ${r.metrics.polls} attempts` : r ? `${formatDurationCompact(data.policy.runtimeMs)} scheduled` : 'Historical archive only',
      tone: unattended !== null ? 'mint' : r ? 'amber' : 'muted',
      destination: { tab: 'morning' },
    },
    {
      id: 'recovery',
      title: 'Unattended evidence',
      value: unattended !== null ? 'Operator-attested' : r?.mode === 'simulated' ? 'Simulated' : r ? 'Pending' : history ? 'Historical' : 'Unavailable',
      detail: w
        ? `Clean exit: ${w.cleanExit ? 'yes' : 'not achieved'} · ${r.metrics.recoveries} recoveries`
        : r ? `${r.metrics.recoveries} interrupted resumes` : history
          ? `Draft #3 · ${history.checkpoints.length} checkpoints`
          : 'No recovery record',
      tone: unattended !== null ? 'mint' : w && (w.unconfirmed > 0 || !w.cleanExit) ? 'coral' : history ? 'mint' : 'amber',
      destination: r ? { tab: 'morning' } : { tab: 'proof', section: 'recovery' },
    },
  ];
}

export type EventGroup =
  | { kind: 'single'; key: string; entry: Entry; significant: boolean }
  | { kind: 'group'; key: string; label: string; count: number; from: string; to: string; entries: Entry[] };

export function groupEvents(events: Entry[]): EventGroup[] {
  const groups: EventGroup[] = [];
  let routineBuffer: Entry[] = [];

  const flush = () => {
    if (!routineBuffer.length) return;
    if (routineBuffer.length === 1) {
      const only = routineBuffer[0]!;
      groups.push({ kind: 'single', key: `e-${only.seq}`, entry: only, significant: false });
    } else {
      const first = routineBuffer[0]!;
      const last = routineBuffer.at(-1)!;
      groups.push({
        kind: 'group',
        key: `g-${first.seq}-${last.seq}`,
        label: `${routineBuffer.length} routine polling events`,
        count: routineBuffer.length,
        from: clock(Date.parse(first.utc)),
        to: clock(Date.parse(last.utc)),
        entries: routineBuffer,
      });
    }
    routineBuffer = [];
  };

  for (const e of events) {
    const obs = e.poll?.observation;
    const isRoutine =
      (e.type === 'poll' || e.type === 'idle') &&
      e.status === 'active' &&
      (!obs || (obs.gate === 'OK' && (obs.change === 'stable' || obs.change === 'baseline')));
    if (isRoutine) {
      routineBuffer.push(e);
    } else {
      flush();
      groups.push({ kind: 'single', key: `e-${e.seq}`, entry: e, significant: true });
    }
  }
  flush();
  return groups;
}

export type ChecklistRow = {
  id: string;
  label: string;
  status: EvidenceStatus;
  note: string;
};

export function buildHackathonChecklist(
  data: Watch | undefined,
  history: Archive | undefined,
): { official: ChecklistRow[]; safeguards: ChecklistRow[] } {
  const r = data?.report;
  const w = r?.watch;
  const unattended = attestedRuntime(data);

  return {
    official: [
      { id: 'repo', label: 'Public GitHub repo, MIT license & README', status: 'pending', note: 'Present locally; public visibility and final pushed SHA pending verification.' },
      { id: 'tirion', label: 'Tirion as primary development tool', status: history ? 'verified' : 'pending', note: 'Foundation and S7773 repair proposals created in Tirion; attach session log before submitting.' },
      { id: 'sonar-main', label: 'Public SonarQube Cloud main gate', status: 'pending', note: 'Final main gate not supplied by this journal. A monitored repository reading or historical PR gate cannot establish it.' },
      { id: 'omega', label: 'Working team on real Future AGI Omega', status: w ? r.mode === 'live' && w.completed ? 'verified' : 'pending' : history ? 'verified' : 'unavailable', note: w ? `${w.completed} ${r.mode === 'simulated' ? 'simulated' : 'genuine'} watch cycles. Separate from historical repairs.` : history ? `${history.handoffs.length} historical handoffs recorded.` : 'Unavailable.' },
      { id: 'six-hour', label: '≥6 consecutive unattended live hours', status: unattended !== null ? 'demonstrated' : 'pending',
        note: unattended !== null && w
          ? `${formatRuntime(w.longestObservedSpanMs)} observed. ${formatRuntime(unattended)} unattended (operator-attested). ${attestationLimit}`
          : r?.mode === 'simulated' ? 'Simulated fixture does not qualify.' : w && !w.cleanExit ? 'Clean exit not yet achieved.' : 'Pending reviewed evidence of unattended operation.' },
      { id: 'recovery', label: 'Live pull-the-plug crash recovery', status: history ? 'demonstrated' : 'unavailable', note: 'Draft #3 resumed same Omega workflow after two kills (operator-assisted).' },
      { id: 'video', label: '≤3-minute demo video & tool feedback', status: 'pending', note: 'Judge Mode guides the flow locally; video and feedback form remain due.' },
    ],
    safeguards: [
      { id: 'worktree', label: 'Isolated repair branches & worktrees', status: 'verified', note: 'Workers never repair main directly; dashboard-v2 stays isolated.' },
      { id: 'ce-proof', label: 'Exact candidate Compute Engine task proof', status: 'pending', note: 'Both historical drafts remain merge-blocked until automated CE proof agrees.' },
      { id: 'approval', label: 'Human approval gate & zero auto-merge', status: 'verified', note: 'Read-only observatory; no merge, push, or repair triggers in the UI.' },
      { id: 'csp', label: 'Strict CSP & ephemeral in-memory auth', status: 'verified', note: 'Zero inline styles, zero external requests, zero browser storage persistence.' },
    ],
  };
}
