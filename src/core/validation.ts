/**
 * Identity-based validation memo for hot paths.
 *
 * Core params and configs are treated as immutable after construction. This
 * module remembers which objects have already been validated so the hot loop
 * does not re-walk them every step. Public `validate*` functions keep their
 * throwing behaviour and remain the only way to validate a fresh object.
 *
 * Contract: callers must not mutate a params/config object after it has been
 * used in a step. Objects produced by battery/payload overrides are new each
 * step, so they are validated once per new object and then collected.
 */

const validated = new WeakSet<object>();

export function validateOnce<T extends object>(
  value: T,
  validate: (value: T) => void,
): void {
  if (validated.has(value)) return;
  validate(value);
  validated.add(value);
}

/**
 * Record that a value derived from an already-validated object is itself
 * valid, so the hot path need not re-walk it. The caller owns that proof.
 */
export function markValidated<T extends object>(value: T): T {
  validated.add(value);
  return value;
}
