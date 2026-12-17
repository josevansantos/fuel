// "Por que aconteceu": the story of one evaluation run, in time order, read
// from its per-second numbers. Pure: no React, no DOM, deterministic. The
// idea comes from loadsketch's run diagnosis; the rules are Fuel's own.

export type StoryKind = 'trigger' | 'saturate' | 'amplify' | 'latency' | 'fail' | 'recover' | 'stuck';

export interface StoryEvent {
  /** Simulated second the event happened. */
  time: number;
  kind: StoryKind;
  text: string;
}

/** What a component did in one simulated second. */
export interface NodeSecond {
  utilization: number;
  arrivalRate: number;
  failedRate: number;
  droppedRate: number;
  retriedRate: number;
}

export interface RunSecond {
  time: number;
  p95: number;
  successRate: number;
  nodes: Record<string, NodeSecond>;
}

/** Something the scenario does on purpose: a load spike, a scheduled failure. */
export interface Trigger {
  time: number;
  /** When it stops, if it does before the run ends. */
  until?: number;
  text: string;
}

export interface ExplainInput {
  seconds: RunSecond[];
  labels: Record<string, string>;
  targets: { p95Ms: number; minSuccessRate: number };
  warmupSec: number;
  triggers: Trigger[];
}

/** Retries count as amplification from this share of what reaches a component. */
export const AMPLIFY_SHARE = 0.2;
/** At most this many components are named for saturation and for retries. */
const MAX_NAMED = 3;

const ORDER: StoryKind[] = ['trigger', 'saturate', 'amplify', 'latency', 'fail', 'recover', 'stuck'];

const pct = (x: number) => `${(x * 100).toFixed(1).replace('.', ',')}%`;
const ms = (x: number) => `${Math.round(x)} ms`;
const rate = (x: number) => `${x >= 10 ? Math.round(x) : x.toFixed(1).replace('.', ',')} req/s`;

export function explainRun({ seconds, labels, targets, warmupSec, triggers }: ExplainInput): StoryEvent[] {
  const measured = seconds.filter((s) => s.time > warmupSec);
  const label = (id: string) => labels[id] ?? id;
  const events: StoryEvent[] = triggers.map((t) => ({ time: t.time, kind: 'trigger', text: t.text }));

  // Components reaching full use, earliest first.
  const saturated = new Map<string, number>();
  for (const s of measured) {
    for (const [id, n] of Object.entries(s.nodes)) if (n.utilization >= 1 && !saturated.has(id)) saturated.set(id, s.time);
  }
  [...saturated].sort((a, b) => a[1] - b[1]).slice(0, MAX_NAMED).forEach(([id, time]) => {
    events.push({ time, kind: 'saturate', text: `${label(id)} chega a 100% de uso: o que passa disso espera na fila ou é recusado.` });
  });

  // Retries that add a real share on top of the load that caused them.
  const amplified = new Map<string, { time: number; retried: number; arrival: number }>();
  for (const s of measured) {
    for (const [id, n] of Object.entries(s.nodes)) {
      if (amplified.has(id) || n.retriedRate < 1 || n.retriedRate < AMPLIFY_SHARE * n.arrivalRate) continue;
      amplified.set(id, { time: s.time, retried: n.retriedRate, arrival: n.arrivalRate });
    }
  }
  [...amplified].sort((a, b) => a[1].time - b[1].time).slice(0, MAX_NAMED).forEach(([id, a]) => {
    const share = a.arrival > 0 ? ` (${pct(a.retried / a.arrival)} do que chega)` : '';
    events.push({ time: a.time, kind: 'amplify', text: `As novas tentativas de ${label(id)} somam ${rate(a.retried)}${share}: a carga que causou a falha cresce.` });
  });

  const slow = measured.find((s) => s.p95 > targets.p95Ms);
  if (slow) events.push({ time: slow.time, kind: 'latency', text: `O p95 passa da meta: ${ms(slow.p95)} (meta ${ms(targets.p95Ms)}).` });

  const failing = (s: RunSecond) => s.successRate < targets.minSuccessRate;
  const firstFail = measured.find(failing);
  if (firstFail) {
    const worst = Object.entries(firstFail.nodes)
      .map(([id, n]) => ({ id, lost: n.failedRate + n.droppedRate }))
      .filter((w) => w.lost > 0)
      .sort((a, b) => b.lost - a.lost || (a.id < b.id ? -1 : 1))[0];
    const who = worst ? `; quem mais perde é ${label(worst.id)} (${rate(worst.lost)})` : '';
    events.push({ time: firstFail.time, kind: 'fail', text: `A taxa de sucesso cai para ${pct(firstFail.successRate)} (meta ${pct(targets.minSuccessRate)})${who}.` });

    const last = measured[measured.length - 1];
    if (failing(last)) {
      // Only a failure that a trigger started and that outlived it sustains itself;
      // one that began before any trigger is a design too small for the load.
      const ended = triggers
        .filter((t) => t.until !== undefined && t.time <= firstFail.time && t.until <= last.time)
        .sort((a, b) => b.until! - a.until!)[0];
      const after = ended ? ` mesmo depois do fim do gatilho (${ended.until} s): uma falha que se sustenta sozinha` : '';
      events.push({ time: last.time, kind: 'stuck', text: `A execução termina ainda abaixo da meta${after}.` });
    } else {
      const lastFailIndex = measured.map(failing).lastIndexOf(true);
      events.push({ time: measured[lastFailIndex + 1].time, kind: 'recover', text: 'A taxa de sucesso volta à meta e fica nela até o fim.' });
    }
  }

  return events.sort((a, b) => a.time - b.time || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}
