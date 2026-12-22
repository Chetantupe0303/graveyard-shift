import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react';
import { ArrowRight, ShieldAlert, X } from 'lucide-react';
import type { EvidenceDestination, OrbitPoint } from './orbitMath.js';
import { Facts, human, Identifier, stamp } from './ui.js';

export function containTab(event: KeyboardEvent, close: HTMLButtonElement | null) {
  if (event.key !== 'Tab') return;
  const controls = close?.closest('[role="dialog"]')?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, a[href]');
  if (!controls?.length) return;
  const first = controls[0]!;
  const last = controls[controls.length - 1]!;
  if (document.activeElement === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function Drawer({
  title,
  kicker,
  onClose,
  children,
}: {
  title: string;
  kicker: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<Element | null>(null);

  const dismiss = useEffectEvent(onClose);
  useEffect(() => {
    previousFocus.current = document.activeElement;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      containTab(event, closeRef.current);
      if (event.key === 'Escape') {
        event.stopPropagation();
        dismiss();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if ((previousFocus.current instanceof HTMLElement || previousFocus.current instanceof SVGElement) && previousFocus.current.isConnected) {
        previousFocus.current.focus();
      }
    };
  }, []);

  return (
    <div className="drawer-layer" role="presentation">
      <button type="button" className="drawer-scrim" aria-label="Close details panel" onClick={onClose} />
      <div className="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <div className="drawer-head">
          <div>
            <small className="kicker">{kicker}</small>
            <h2 id="drawer-title">{title}</h2>
          </div>
          <button ref={closeRef} type="button" className="icon-btn" aria-label="Close drawer" onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </div>
  );
}

export function EventDrawer({
  point,
  onClose,
  onJump,
}: {
  point: OrbitPoint;
  onClose: () => void;
  onJump: (dest: EvidenceDestination) => void;
}) {
  const e = point.entry;
  const statusClass =
    point.kind === 'failure'
      ? 'pill coral'
      : point.kind === 'checkpoint' || point.kind === 'recovery'
        ? 'pill mint'
        : 'pill subtle';

  const rows: [string, ReactNode][] = [
    ['Local time', stamp(point.utc)],
    ['Journal UTC', point.utc],
    ['Sequence', `#${point.seq}`],
    ['Event type', e ? human(e.type) : human(point.step)],
    ['Outcome', point.outcome],
    ['Agent / workflow', point.agent],
    ['Step', human(point.step)],
    ['Duration (ms)', point.durationMs !== null ? `${point.durationMs} ms` : 'Unavailable'],
  ];

  if (point.pollNumber !== null) rows.push(['Poll', `#${point.pollNumber}`]);
  if (point.backoff) rows.push(['Retry delayed', stamp(point.backoff.utc)], ['Backoff receipt', point.backoff.evidence]);
  if (point.gate) {
    rows.push(['Sonar quality gate', <span className={point.gate === 'OK' ? 'text-mint' : 'text-coral'}>{point.gate}</span>]);
  }
  if (point.unresolved !== undefined) rows.push(['Unresolved issues', point.unresolved]);
  if (point.change) rows.push(['Snapshot change', point.change]);
  if (e?.poll?.observation) {
    rows.push(['Scout', `${e.poll.observation.scoutMs} ms`], ['Verifier', `${e.poll.observation.verifierMs} ms`]);
  }
  if (point.checkpoint) rows.push(['Checkpoint receipt', <Identifier label="Checkpoint" value={point.checkpoint} />]);
  if (point.analysisId) rows.push(['Analysis ID', <Identifier label="Analysis" value={point.analysisId} />]);
  if (point.workflow) rows.push(['Workflow ID', <Identifier label="Workflow" value={point.workflow} />]);
  if (point.receipt) rows.push(['Receipt', <Identifier label="Receipt" value={point.receipt} />]);
  if (e) {
    rows.push(['Fence', e.fence]);
    rows.push(['Queue depth', e.queueDepth]);
    rows.push(['Correlation', <Identifier label="Correlation" value={e.correlationId} />]);
    rows.push(['Ledger ref', e.evidence]);
    if (e.taskId) rows.push(['Task', <Identifier label="Task" value={e.taskId} />]);
    if (e.runId) rows.push(['Run', <Identifier label="Run" value={e.runId} />]);
  }

  return (
    <Drawer
      kicker={e ? `${e.mode === 'simulated' ? 'Simulated fixture' : 'Shift journal'} · event #${point.seq}` : 'Historical archive · draft #2'}
      title={point.label}
      onClose={onClose}
    >
      <div className="drawer-status-row">
        <span className={statusClass}>{point.outcome}</span>
        <span className="pill outline">{point.checkpoint ? 'Checkpoint saved' : point.unconfirmed ? 'No receipt' : human(point.step)}</span>
      </div>
      {point.unconfirmed && (
        <div className="drawer-callout coral">
          <ShieldAlert size={16} />
          <span>This poll attempt never received a confirmed receipt in this snapshot. No continuity is assumed across it.</span>
        </div>
      )}
      <Facts rows={rows} />
      <div className="drawer-actions">
        <button
          type="button"
          className="primary"
          onClick={() => {
            onClose();
            onJump(e ? { tab: 'morning' } : { tab: 'proof', section: 'repair' });
          }}
        >
          {e ? 'Open Morning briefing' : 'Open Proof workspace'}
          <ArrowRight />
        </button>
      </div>
    </Drawer>
  );
}
