/**
 * Viewer gain presets. Values come only from the committed JSON files, using
 * exactly the same builder as the benchmark (`withGains` for the tuned vector),
 * so the viewer cannot silently disagree with the reported result. The two ZN
 * reaction-curve variants that hard-fail are deliberately not offered.
 */

import type { ControllerParams } from "../../core/control/types";
import { withGains } from "../../core/tuning/params";
import znJson from "../../../data/znGains.json";
import tunedJson from "../../../data/tunedGains.json";

type GainGroupSubset = Pick<ControllerParams, "position" | "attitude" | "rate">;

export type PresetId =
  | "m3-default"
  | "zn-ultimate"
  | "zn-reaction-pi-rate-only"
  | "autotuned";

/** Selector value when a slider has been moved after a preset was loaded. */
export const CUSTOM_PRESET_ID = "custom";

export const PRESETS: readonly { readonly id: PresetId; readonly label: string }[] = [
  { id: "m3-default", label: "M3 default" },
  { id: "zn-ultimate", label: "Ziegler-Nichols ultimate-gain" },
  { id: "zn-reaction-pi-rate-only", label: "ZN reaction-curve PI (rate only)" },
  { id: "autotuned", label: "Autotuned" },
];

const zn = znJson as unknown as {
  readonly ultimate: GainGroupSubset;
  readonly reactionPI_rateOnly: GainGroupSubset;
};
const tunedVector = (tunedJson as { readonly vector: readonly number[] }).vector;

/** Pure: build the exact ControllerParams for a committed preset. */
export function presetParams(base: ControllerParams, id: PresetId): ControllerParams {
  switch (id) {
    case "m3-default":
      return base;
    case "zn-ultimate":
      return { ...base, ...zn.ultimate };
    case "zn-reaction-pi-rate-only":
      return { ...base, ...zn.reactionPI_rateOnly };
    case "autotuned":
      return withGains(base, tunedVector);
  }
}
