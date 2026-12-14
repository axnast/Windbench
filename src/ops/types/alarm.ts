/**
 * Alarm payload type (protocol §5.4). Field names are UNVERIFIED
 * (protocol §10) — treat every string field as untrusted data.
 */

export interface AlarmPayload {
  /** Epoch ms. Displayed only; never used as sim time. */
  readonly timestamp: number;
  readonly latitude: number;
  readonly longitude: number;
  /** Treated as relative-to-takeoff hover altitude. */
  readonly altitude_msl: number;
  readonly metadata: {
    readonly sensor_id: string;
    readonly zone_name?: string;
    readonly severity?: "low" | "medium" | "high" | "critical";
    readonly [k: string]: unknown;
  };
}
