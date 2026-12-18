// The interview's stages as a pure state machine. Time comes in as an
// argument (`now`, epoch ms), so tests drive the clock and the UI passes
// Date.now(). Each stage ends at an absolute deadline: closing the tab does
// not pause the clock, as in a real interview. There is no way back.

export const STAGES = ['requirements', 'estimates', 'design', 'deepDive', 'result'] as const;
export type Stage = (typeof STAGES)[number];
/** Stages with a clock; the result has none. */
export type TimedStage = Exclude<Stage, 'result'>;

/** Minutes each timed stage lasts. */
export const STAGE_MINUTES: Record<TimedStage, number> = {
  requirements: 5,
  estimates: 5,
  design: 25,
  deepDive: 10,
};

/** When the warning that time is almost over goes out. */
export const WARNING_MS = 60_000;

export interface InterviewClock {
  stage: Stage;
  /** When the current stage started, epoch ms. */
  stageStartedAt: number;
  /** When the current stage ends by itself, epoch ms; null at the result. */
  deadline: number | null;
  /** Time spent in each finished stage, ms. */
  spentMs: Partial<Record<TimedStage, number>>;
}

const minutes = (m: number) => m * 60_000;

function nextStage(stage: Stage): Stage {
  return STAGES[Math.min(STAGES.indexOf(stage) + 1, STAGES.length - 1)];
}

function enter(stage: Stage, at: number, spentMs: InterviewClock['spentMs']): InterviewClock {
  return { stage, stageStartedAt: at, deadline: stage === 'result' ? null : at + minutes(STAGE_MINUTES[stage]), spentMs };
}

/** A new interview, at the requirements. */
export function startClock(now: number): InterviewClock {
  return enter('requirements', now, {});
}

/**
 * The next stage, now: the "Avançar" button. The time spent is what passed
 * since the stage started, never more than its length. At the result it
 * changes nothing.
 */
export function advance(clock: InterviewClock, now: number): InterviewClock {
  if (clock.stage === 'result' || clock.deadline === null) return clock;
  const stage = clock.stage as TimedStage;
  const end = Math.min(Math.max(now, clock.stageStartedAt), clock.deadline);
  const spentMs = { ...clock.spentMs, [stage]: end - clock.stageStartedAt };
  return enter(nextStage(stage), end, spentMs);
}

/**
 * Every stage whose deadline has passed ends by itself, and the next one
 * starts at that deadline, not now: after a reload half an hour later, the
 * stages that ran out meanwhile are over, and the current one has only what
 * is left of its own time. `ended` lists the stages that ended here.
 */
export function catchUp(clock: InterviewClock, now: number): { clock: InterviewClock; ended: TimedStage[] } {
  let current = clock;
  const ended: TimedStage[] = [];
  while (current.deadline !== null && now >= current.deadline) {
    ended.push(current.stage as TimedStage);
    current = advance(current, current.deadline);
  }
  return { clock: current, ended };
}

/** Milliseconds left in the current stage (never negative); null at the result. */
export function remainingMs(clock: InterviewClock, now: number): number | null {
  return clock.deadline === null ? null : Math.max(0, clock.deadline - now);
}

/** "04:59" for the timer. */
export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
