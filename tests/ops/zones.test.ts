import { describe, expect, it } from "vitest";
import { evaluateDockPlacement, zoneFeedMissing } from "../../src/ops/engine/zones";
import { defaultSiteAirspace, type SiteAirspaceConfig } from "../../src/ops/types/airspace";

const site = defaultSiteAirspace();

describe("evaluateDockPlacement", () => {
  it("default site: dock is clean", () => {
    const p = evaluateDockPlacement(site);
    expect(p.dockOutsideGeofence).toBe(false);
    expect(p.dockInNfz).toBe(false);
    expect(p.dockBufferWarning).toBe(false);
  });

  it("dock inside an NFZ is reported with the zone name", () => {
    const moved: SiteAirspaceConfig = {
      ...site,
      dockPosition: { x: 60, y: 40 },
    };
    const p = evaluateDockPlacement(moved);
    expect(p.dockInNfz).toBe(true);
    expect(p.dockInNfzName).toBe("Substation");
  });

  it("dock outside the geofence is reported", () => {
    const moved: SiteAirspaceConfig = {
      ...site,
      dockPosition: { x: 150, y: 0 },
    };
    expect(evaluateDockPlacement(moved).dockOutsideGeofence).toBe(true);
  });

  it("dock within 20 m of a zone edge warns", () => {
    const moved: SiteAirspaceConfig = {
      ...site,
      dockPosition: { x: 30, y: 40 },
    };
    const p = evaluateDockPlacement(moved);
    expect(p.dockBufferM).toBeCloseTo(15, 9);
    expect(p.dockBufferWarning).toBe(true);
  });

  it("unsynced NFZs do not count", () => {
    const moved: SiteAirspaceConfig = {
      ...site,
      dockPosition: { x: 60, y: 40 },
      nfzs: site.nfzs.map((z) => ({ ...z, synced: false })),
    };
    expect(evaluateDockPlacement(moved).dockInNfz).toBe(false);
  });
});

describe("zoneFeedMissing", () => {
  it("flags the fault toggle (fail closed)", () => {
    expect(zoneFeedMissing(site)).toBe(false);
    expect(zoneFeedMissing({ ...site, zoneDataAvailable: false })).toBe(true);
  });
});
