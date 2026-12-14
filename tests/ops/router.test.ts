import { describe, expect, it } from "vitest";
import { routeNfz } from "../../src/ops/engine/nfzRouter";
import { defaultSiteAirspace, type SiteAirspaceConfig } from "../../src/ops/types/airspace";

const site = defaultSiteAirspace();

describe("routeNfz", () => {
  it("goes straight when the path is clear", () => {
    const route = routeNfz({ x: 0, y: 0 }, { x: 30, y: -20 }, site);
    expect(route.found).toBe(true);
    expect(route.waypoints).toEqual([{ x: 30, y: -20 }]);
    expect(route.lengthM).toBeCloseTo(Math.hypot(30, 20), 9);
  });

  it("wraps the Substation NFZ with at least 3.5 m clearance", () => {
    // Straight line from dock to (90, 60) passes through the Substation rect (45..75, 30..50).
    const route = routeNfz({ x: 0, y: 0 }, { x: 90, y: 60 }, site);
    expect(route.found).toBe(true);
    expect(route.waypoints.length).toBeGreaterThan(1);
    expect(route.waypoints[route.waypoints.length - 1]).toEqual({ x: 90, y: 60 });
    expect(route.minClearanceM).toBeGreaterThanOrEqual(3.5 - 1e-9);
    expect(route.lengthM).toBeGreaterThan(Math.hypot(90, 60));
  });

  it("returns found=false when the goal is inside an NFZ", () => {
    const route = routeNfz({ x: 0, y: 0 }, { x: 60, y: 40 }, site);
    expect(route.found).toBe(false);
  });

  it("returns found=false when an NFZ wall blocks the dock", () => {
    const walled: SiteAirspaceConfig = {
      ...site,
      geofence: {
        id: "fence",
        name: "Fence",
        type: "geofence",
        shape: {
          kind: "polygon",
          vertices: [
            { x: -50, y: -50 },
            { x: 50, y: -50 },
            { x: 50, y: 50 },
            { x: -50, y: 50 },
          ],
        },
        synced: true,
        lastModifiedSimSec: 0,
      },
      nfzs: [
        {
          id: "wall",
          name: "Wall",
          type: "nfz",
          shape: {
            kind: "polygon",
            vertices: [
              { x: -50, y: -5 },
              { x: 50, y: -5 },
              { x: 50, y: 5 },
              { x: -50, y: 5 },
            ],
          },
          synced: true,
          lastModifiedSimSec: 0,
        },
      ],
    };
    const route = routeNfz({ x: 0, y: -30 }, { x: 0, y: 30 }, walled);
    expect(route.found).toBe(false);
    expect(route.waypoints).toEqual([]);
  });

  it("is deterministic: identical inputs give identical paths", () => {
    const a = routeNfz({ x: 0, y: 0 }, { x: -80, y: 60 }, site);
    const b = routeNfz({ x: 0, y: 0 }, { x: -80, y: 60 }, site);
    expect(a).toEqual(b);
    expect(a.found).toBe(true);
    expect(a.minClearanceM).toBeGreaterThanOrEqual(3.5 - 1e-6);
  });

  it("ignores unsynced NFZs", () => {
    const withUnsynced: SiteAirspaceConfig = {
      ...site,
      nfzs: site.nfzs.map((z) => ({ ...z, synced: false })),
    };
    const route = routeNfz({ x: 0, y: 0 }, { x: 90, y: 60 }, withUnsynced);
    expect(route.found).toBe(true);
    expect(route.waypoints).toEqual([{ x: 90, y: 60 }]);
  });

  it("handles start == goal", () => {
    const route = routeNfz({ x: 5, y: 5 }, { x: 5, y: 5 }, site);
    expect(route.found).toBe(true);
    expect(route.waypoints).toEqual([]);
    expect(route.lengthM).toBe(0);
  });
});
