/**
 * Ops airspace types and the default site. Pure data, DOM-free.
 *
 * All coordinates are local metres relative to the dock: x East, y North,
 * z Up (relative to takeoff). Every numeric value here is a DESIGN-CHOICE
 * (see docs/v1.5-ops-protocol.md §3, §10); nothing is verified FlytBase
 * behaviour.
 */

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** Ops ENU vector (object form). Distinct from the core tuple `Vec3`. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type ZoneShape =
  | { readonly kind: "polygon"; readonly vertices: readonly Vec2[] }
  | { readonly kind: "circle"; readonly center: Vec2; readonly radiusM: number };

export interface AirspaceZone {
  readonly id: string;
  readonly name: string;
  readonly type: "geofence" | "nfz";
  readonly shape: ZoneShape;
  /** Only synced zones are enforced (docs/v1.5-ops-protocol.md §3). */
  readonly synced: boolean;
  readonly lastModifiedSimSec: number;
}

export interface DeviceZoneLimits {
  readonly maxAltitudeM: number;
  readonly maxDistanceM: number;
  readonly minDockBufferM: number;
  readonly safeTakeoffAltM: number;
  readonly taskAltitudeM: number;
}

export interface SiteAirspaceConfig {
  /** WGS84 anchor for the geo-projection shim (geoProjection.ts). */
  readonly anchor: { readonly latDeg: number; readonly lonDeg: number };
  readonly dockPosition: Vec2;
  readonly safeLandingPoint: Vec2;
  readonly geofence: AirspaceZone | null;
  readonly nfzs: readonly AirspaceZone[];
  readonly limits: DeviceZoneLimits;
  /** Fault toggle: zone feed missing -> fail closed (takeoff refused). */
  readonly zoneDataAvailable: boolean;
}

function rect(cx: number, cy: number, w: number, h: number): Vec2[] {
  const hw = w / 2;
  const hh = h / 2;
  return [
    { x: cx - hw, y: cy - hh },
    { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh },
    { x: cx - hw, y: cy + hh },
  ];
}

/** The protocol §3 default site. All values DESIGN-CHOICE. */
export function defaultSiteAirspace(): SiteAirspaceConfig {
  return {
    // DESIGN-CHOICE: Pune industrial perimeter anchor (§3).
    anchor: { latDeg: 18.559, lonDeg: 73.941 },
    dockPosition: { x: 0, y: 0 },
    safeLandingPoint: { x: -30, y: -25 },
    geofence: {
      id: "geofence-main",
      name: "Main Geofence",
      type: "geofence",
      // DESIGN-CHOICE: 200 m (E-W) x 160 m (N-S) rectangle, dock inside (§3).
      shape: { kind: "polygon", vertices: rect(0, 0, 200, 160) },
      synced: true,
      lastModifiedSimSec: 0,
    },
    nfzs: [
      {
        id: "nfz-substation",
        name: "Substation",
        type: "nfz",
        // DESIGN-CHOICE: ~30 x 20 m centred (60, 40) (§3).
        shape: { kind: "polygon", vertices: rect(60, 40, 30, 20) },
        synced: true,
        lastModifiedSimSec: 0,
      },
      {
        id: "nfz-tank-farm",
        name: "Tank Farm",
        type: "nfz",
        // DESIGN-CHOICE: circle r = 18 m at (-40, 70) (§3).
        shape: { kind: "circle", center: { x: -40, y: 70 }, radiusM: 18 },
        synced: true,
        lastModifiedSimSec: 0,
      },
    ],
    limits: {
      // DESIGN-CHOICE: protocol §3 limits.
      maxAltitudeM: 100,
      maxDistanceM: 250,
      minDockBufferM: 20,
      // DESIGN-CHOICE: climb-out altitude before horizontal routing (§4.7).
      safeTakeoffAltM: 10,
      taskAltitudeM: 40,
    },
    zoneDataAvailable: true,
  };
}

/** Zones that enforcement must honour: synced only, and only with a live feed. */
export function enforcedZones(config: SiteAirspaceConfig): {
  readonly geofence: AirspaceZone | null;
  readonly nfzs: readonly AirspaceZone[];
} {
  if (!config.zoneDataAvailable) return { geofence: null, nfzs: [] };
  return {
    geofence:
      config.geofence !== null && config.geofence.synced ? config.geofence : null,
    nfzs: config.nfzs.filter((z) => z.synced),
  };
}
