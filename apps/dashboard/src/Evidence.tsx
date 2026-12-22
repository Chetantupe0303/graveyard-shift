import { useState } from 'react';
import type { Archive } from './contracts.js';

function Code({ text, added }: { text: string; added: boolean }) {
  const parts = text.split(/(Number\.isFinite|const total|let total = 0;\n {2}total|isFinite|if|throw|new|RangeError|'overflow'|reduce)/);
  return (
    <pre>
      <span>{added ? '+ After' : '− Before'}</span>
      <code className="diff-code">
        {parts.map((part, i) => {
          if (!(i % 2)) return part;
          return /^(Number\.isFinite|isFinite|const total|let total)/.test(part) ? <mark key={i}>{part}</mark> : <i key={i}>{part}</i>;
        })}
      </code>
    </pre>
  );
}

export function Inspector({ history: a, step, compact = false }: { history: Archive; step: number; compact?: boolean }) {
  const [split, setSplit] = useState(true);
  return (
    <section className="panel inspector">
      <div className="heading">
        {compact ? <code>{a.source}</code> : <h2>Before / After</h2>}
        <button type="button" className="layout-switch" onClick={() => setSplit(!split)}>
          {split ? 'Stack changes' : 'Compare side by side'}
        </button>
      </div>
      {!compact && <p>{a.source} · final reviewed diff · draft #2</p>}
      {[1, 0].map(i => {
        const change = a.changes[i]!;
        return (
          <div key={i} className={step === (i ? 5 : 8) ? 'change current' : 'change'}>
            <h3>{i ? 'L10 · Check the number without converting it' : 'L5–6 · Remove an unused starting value'}</h3>
            <div className={split ? 'diff split' : 'diff'}>
              <Code text={change.before} added={false} />
              <Code text={change.after} added />
            </div>
            {!compact && <p>
              {i
                ? 'The intermediate is already numeric. Number.isFinite avoids coercion and preserves the overflow check.'
                : 'Lint stopped publication. A second approved Tirion proposal assigns the sum once instead of immediately overwriting zero.'}
            </p>}
          </div>
        );
      })}
    </section>
  );
}
