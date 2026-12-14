import { describe, expect, it } from "vitest";
import { createGeoProjection } from "../../src/ops/engine/geoProjection";
import { defaultSiteAirspace } from "../../src/ops/types/airspace";

describe("geoProjection", () => {
  const proj = createGeoProjection(defaultSiteAirspace().anchor);

  it("maps the anchor to ENU origin", () => {
    expect(proj.wgs84ToEnu(18.559, 73.941)).toEqual({ x: 0, y: 0 });
  });

  it("round-trips lat/lon -> ENU -> lat/lon", () => {
    const enu = proj.wgs84ToEnu(18.5595, 73.9418);
    const back = proj.enuToWgs84(enu.x, enu.y);
    expect(back.latDeg).toBeCloseTo(18.5595, 10);
    expect(back.lonDeg).toBeCloseTo(73.9418, 10);
  });

  it("1 degree of latitude is ~111.2 km at the anchor", () => {
    const enu = proj.wgs84ToEnu(19.559, 73.941);
    expect(enu.y).toBeCloseTo(111_195, -2);
    expect(enu.x).toBeCloseTo(0, 9);
  });
});
