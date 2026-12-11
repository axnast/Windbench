/** Guards for the tuning CLI's start/resume/extend modes. */

export type RunMode = "start" | "resume" | "extend";

/**
 * A plain start must not silently reset an existing run, and a resume must
 * have a checkpoint to read. Throws with an actionable message otherwise.
 */
export function assertRunMode(
  mode: RunMode,
  checkpointPath: string,
  checkpointExists: boolean,
  force: boolean,
): void {
  if (mode === "start" && checkpointExists && !force) {
    throw new Error(
      `${checkpointPath} already exists; use --resume/--extend, or pass --force to start over`,
    );
  }
  if (mode !== "start" && !checkpointExists) {
    throw new Error(`${checkpointPath} does not exist; nothing to ${mode}`);
  }
}

/** A resumed run must use the same cost horizon it was checkpointed with. */
export function assertCostHorizon(
  savedSteps: number | undefined,
  steps: number,
): void {
  if (savedSteps !== undefined && savedSteps !== steps) {
    throw new Error(
      `checkpoint was produced with --steps ${savedSteps}; refusing to continue with --steps ${steps}`,
    );
  }
}
