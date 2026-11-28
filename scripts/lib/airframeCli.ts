/** CLI-side file loading for airframe JSON; the parsing itself stays pure. */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  airframeToConfig,
  parseAirframeSpec,
  type AirframeSpec,
} from "../../src/core/multirotor/airframe";
import type { MultirotorConfig } from "../../src/core/multirotor/config";

export interface LoadedAirframe {
  readonly spec: AirframeSpec;
  readonly config: MultirotorConfig;
  readonly configSha256: string;
}

export function configDigest(config: MultirotorConfig): string {
  return createHash("sha256").update(JSON.stringify(config)).digest("hex");
}

export function loadAirframe(path: string): LoadedAirframe {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`cannot read airframe config "${path}": ${detail}`);
  }
  let spec: AirframeSpec;
  try {
    spec = parseAirframeSpec(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`invalid airframe config "${path}": ${detail}`);
  }
  const config = airframeToConfig(spec);
  return { spec, config, configSha256: configDigest(config) };
}
