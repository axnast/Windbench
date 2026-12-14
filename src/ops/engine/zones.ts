/**
 * Zone placement rules evaluated against a site config (protocol §4.4).
 * Pure checks shared by the gate (Phase 2), the runtime fence enforcement,
 * and tests. All thresholds are DESIGN-CHOICE (protocol §10).
 */

import { enforcedZones, type SiteAirspaceConfig } from "../types/airspace";
import { distToZone, pointInZone } from "./geometry";

export interface DockPlacement {
  /** Dock outside the synced geofence. */
  readonly dockOutsideGeofence: boolean;
  /** Dock inside any synced NFZ. */
  readonly dockInNfz: boolean;
  /** Name of the NFZ containing the dock, if any. */
  readonly dockInNfzName: string | null;
  /** Smallest dock-to-zone-edge distance (m); < minDockBufferM warns. */
  readonly dockBufferM: number;
  readonly dockBufferWarning: boolean;
}

export function evaluateDockPlacement(config: SiteAirspaceConfig): DockPlacement {
  const { geofence, nfzs } = enforcedZones(config);
  const dock = config.dockPosition;
  const dockOutsideGeofence =
    geofence !== null ? !pointInZone(dock, geofence) : false;
  let dockInNfzName: string | null = null;
  let minEdge = Number.POSITIVE_INFINITY;
  for (const zone of nfzs) {
    const d = distToZone(dock, zone);
    if (d <= 0 && dockInNfzName === null) dockInNfzName = zone.name;
    const edgeDist = Math.abs(d);
    if (edgeDist < minEdge) minEdge = edgeDist;
  }
  if (geofence !== null) {
    const fenceEdge = Math.abs(distToZone(dock, geofence));
    if (fenceEdge < minEdge) minEdge = fenceEdge;
  }
  return {
    dockOutsideGeofence,
    dockInNfz: dockInNfzName !== null,
    dockInNfzName,
    dockBufferM: minEdge,
    dockBufferWarning: minEdge < config.limits.minDockBufferM,
  };
}

/** True when the zone feed is missing (fail closed: no takeoff). */
export function zoneFeedMissing(config: SiteAirspaceConfig): boolean {
  return !config.zoneDataAvailable;
}
