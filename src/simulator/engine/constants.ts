// Pinned simulation parameters shared by the browser editor and Node-side
// authoritative scoring. Keep these identical everywhere the engine runs.

/** Simulated seconds per tick. */
export const SIM_DT_SECONDS = 1;

/** Monte-Carlo trace samples per tick for latency percentiles. */
export const SIM_TRACE_SAMPLES = 2000;

/** Controller cadence and downscale window match the HPA defaults. */
// https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/
export const AUTOSCALER_INTERVAL_SECONDS = 15;
export const AUTOSCALER_DOWNSCALE_WINDOW_SECONDS = 300;

/** Target cadence for verified leaderboard recomputation during live rounds. */
export const SCORING_RECOMPUTE_CHECKPOINT_SEC = 15;

/** Default maximum players per match (overridable per session). */
export const DEFAULT_MAX_PLAYERS = 32;

/**
 * Editor limits the challenge references must respect (calibration test).
 * A cron of 0.01 req/s fires once every 100 s; a weight of 1000 against 1
 * sends 1 request in 1001 to the lighter target.
 */
export const CRON_RATE_MIN = 0.01;
export const CRON_RATE_MAX = 5000;
export const WEIGHT_MAX = 1000;
