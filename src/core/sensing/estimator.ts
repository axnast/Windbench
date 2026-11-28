/**
 * Pure estimator factory and dispatcher.
 *
 * Implementations are plain data-in/data-out functions; no classes and no
 * hidden state. Every returned value is serialisable except the ES-EKF
 * covariance, which is a Float64Array.
 */

import { complementaryStep, createComplementaryState } from "./complementary";
import { eskfStep, createEskfState } from "./eskf";
import type {
  EstimatorParams,
  EstimatorState,
  EstimatorStepResult,
  RawSensors,
} from "./types";

export function createEstimatorState(params: EstimatorParams): EstimatorState {
  switch (params.kind) {
    case "complementary":
      return createComplementaryState();
    case "eskf":
      return createEskfState();
    default:
      throw new RangeError(`unknown estimator kind: ${JSON.stringify(params)}`);
  }
}

export function estimatorStep(
  state: EstimatorState,
  params: EstimatorParams,
  raw: RawSensors,
  dt: number,
): EstimatorStepResult {
  if (state.kind !== params.kind) {
    throw new RangeError("estimator state kind does not match params kind");
  }
  switch (params.kind) {
    case "complementary":
      if (state.kind !== "complementary") throw new RangeError("estimator state mismatch");
      return complementaryStep(state, params, raw, dt);
    case "eskf":
      if (state.kind !== "eskf") throw new RangeError("estimator state mismatch");
      return eskfStep(state, params, raw, dt);
    default:
      throw new RangeError(`unknown estimator kind: ${JSON.stringify(params)}`);
  }
}
