/**
 * Minimal alarm payload handling (protocol §5.4): validate → project to ENU
 * → build a goto command (source stamped by the caller) for the gate.
 * No flow builder, no heartbeat in v1.5.
 *
 * Field names are UNVERIFIED (protocol §10). All metadata strings are
 * untrusted data: truncated and stripped of control characters, rendered
 * as text only, never concatenated into any prompt.
 */

import type { AlarmPayload } from "../types/alarm";
import type { OpsCommand } from "../types/commands";
import type { SiteAirspaceConfig } from "../types/airspace";
import { createGeoProjection } from "./geoProjection";

/** Untrusted text hygiene: strip control chars, trim, truncate to 80. */
export function sanitizeUntrustedText(value: unknown, maxLength = 80): string {
  const raw = typeof value === "string" ? value : "";
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLength);
}

export type AlarmValidation =
  | { readonly ok: true; readonly payload: AlarmPayload }
  | { readonly ok: false; readonly errors: readonly string[] };

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function validateAlarmPayload(payload: unknown): AlarmValidation {
  const errors: string[] = [];
  if (typeof payload !== "object" || payload === null) {
    return { ok: false, errors: ["payload is not an object"] };
  }
  const p = payload as Record<string, unknown>;
  if (!isFiniteNumber(p.timestamp)) errors.push("timestamp must be a finite number");
  if (!isFiniteNumber(p.latitude) || p.latitude < -90 || p.latitude > 90) {
    errors.push("latitude must be within [-90, 90]");
  }
  if (!isFiniteNumber(p.longitude) || p.longitude < -180 || p.longitude > 180) {
    errors.push("longitude must be within [-180, 180]");
  }
  if (!isFiniteNumber(p.altitude_msl) || p.altitude_msl < 0) {
    errors.push("altitude_msl must be a finite number >= 0");
  }
  const meta = p.metadata as Record<string, unknown> | null;
  if (typeof meta !== "object" || meta === null) {
    errors.push("metadata must be an object");
  } else if (typeof meta.sensor_id !== "string" || meta.sensor_id.trim().length === 0) {
    errors.push("metadata.sensor_id must be a non-empty string");
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, payload: payload as unknown as AlarmPayload };
}

export interface AlarmCommand {
  readonly command: Extract<OpsCommand, { kind: "goto" }>;
  readonly sensorId: string;
  readonly zoneName: string;
  readonly severity: string;
}

/**
 * Project the payload location to site-local ENU (anchor = dock site, so
 * local metres are relative to the dock) and build the goto command.
 * Speed is the site task default (5 m/s, DESIGN-CHOICE).
 */
export function alarmToCommand(payload: AlarmPayload, site: SiteAirspaceConfig): AlarmCommand {
  const proj = createGeoProjection(site.anchor);
  const enu = proj.wgs84ToEnu(payload.latitude, payload.longitude);
  const command: Extract<OpsCommand, { kind: "goto" }> = {
    kind: "goto",
    target: {
      x: enu.x - site.dockPosition.x,
      y: enu.y - site.dockPosition.y,
      // altitude_msl is treated as relative-to-takeoff hover altitude (§5.4).
      z: payload.altitude_msl,
    },
    speedMs: 5,
  };
  return {
    command,
    sensorId: sanitizeUntrustedText(payload.metadata.sensor_id),
    zoneName: sanitizeUntrustedText(payload.metadata.zone_name ?? ""),
    severity: sanitizeUntrustedText(payload.metadata.severity ?? ""),
  };
}
