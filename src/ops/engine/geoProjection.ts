/**
 * WGS84 <-> local ENU projection at the site anchor (protocol §4.1).
 *
 * Equirectangular approximation: over a 200 m site the east-west scale error
 * is negligible for this layer. Pure, deterministic, no clock/randomness.
 */

import type { Vec2 } from "../types/airspace";

const EARTH_RADIUS_M = 6_371_008.8;

export interface GeoAnchor {
  readonly latDeg: number;
  readonly lonDeg: number;
}

export interface GeoProjection {
  /** Lat/lon -> metres East/North of the anchor. */
  wgs84ToEnu(latDeg: number, lonDeg: number): Vec2;
  /** Metres East/North of the anchor -> lat/lon. */
  enuToWgs84(eastM: number, northM: number): { readonly latDeg: number; readonly lonDeg: number };
}

export function createGeoProjection(anchor: GeoAnchor): GeoProjection {
  const latRad = (anchor.latDeg * Math.PI) / 180;
  const metersPerLatDeg = (EARTH_RADIUS_M * Math.PI) / 180;
  const metersPerLonDeg = metersPerLatDeg * Math.cos(latRad);
  return {
    wgs84ToEnu(latDeg: number, lonDeg: number): Vec2 {
      return {
        x: (lonDeg - anchor.lonDeg) * metersPerLonDeg,
        y: (latDeg - anchor.latDeg) * metersPerLatDeg,
      };
    },
    enuToWgs84(eastM: number, northM: number) {
      return {
        latDeg: anchor.latDeg + northM / metersPerLatDeg,
        lonDeg: anchor.lonDeg + eastM / metersPerLonDeg,
      };
    },
  };
}
