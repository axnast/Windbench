import { describe, expect, it } from "vitest";
import {
  circleToPolygon,
  distToPolygonEdge,
  distToZone,
  inflatePolygon,
  pointInPolygon,
  pointInZone,
  segmentInsidePolygon,
  segmentIntersectsPolygon,
} from "../../src/ops/engine/geometry";
import { defaultSiteAirspace } from "../../src/ops/types/airspace";

const square = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

describe("pointInPolygon", () => {
  it("classifies interior and exterior points", () => {
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false);
    expect(pointInPolygon({ x: -1, y: 5 }, square)).toBe(false);
  });

  it("counts edge and vertex points as inside", () => {
    expect(pointInPolygon({ x: 0, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 10, y: 10 }, square)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 0 }, square)).toBe(true);
  });

  it("handles concave polygons", () => {
    const lShape = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(pointInPolygon({ x: 2, y: 8 }, lShape)).toBe(true);
    expect(pointInPolygon({ x: 8, y: 8 }, lShape)).toBe(false);
  });
});

describe("distToZone", () => {
  it("is signed: negative inside, positive outside", () => {
    const site = defaultSiteAirspace();
    const substation = site.nfzs[0]!;
    expect(distToZone({ x: 60, y: 40 }, substation)).toBeCloseTo(-10, 9);
    expect(distToZone({ x: 60, y: 20 }, substation)).toBeCloseTo(10, 9);
    const tankFarm = site.nfzs[1]!;
    expect(distToZone({ x: -40, y: 70 }, tankFarm)).toBeCloseTo(-18, 9);
    expect(distToZone({ x: -40, y: 95 }, tankFarm)).toBeCloseTo(7, 9);
    expect(pointInZone({ x: 60, y: 40 }, substation)).toBe(true);
  });

  it("distToPolygonEdge measures to the nearest edge", () => {
    expect(distToPolygonEdge({ x: 5, y: 5 }, square)).toBeCloseTo(5, 9);
    expect(distToPolygonEdge({ x: 5, y: -3 }, square)).toBeCloseTo(3, 9);
  });
});

describe("segment tests", () => {
  it("detects crossing and touching, rejects disjoint segments", () => {
    expect(segmentIntersectsPolygon({ x: -5, y: 5 }, { x: 15, y: 5 }, square)).toBe(true);
    expect(segmentIntersectsPolygon({ x: -5, y: 5 }, { x: 0, y: 5 }, square)).toBe(true);
    expect(segmentIntersectsPolygon({ x: -5, y: -5 }, { x: 15, y: -5 }, square)).toBe(false);
    expect(segmentIntersectsPolygon({ x: 2, y: 2 }, { x: 8, y: 8 }, square)).toBe(false);
  });

  it("segmentInsidePolygon allows boundary-hugging segments", () => {
    expect(segmentInsidePolygon({ x: 1, y: 1 }, { x: 9, y: 9 }, square)).toBe(true);
    expect(segmentInsidePolygon({ x: 0, y: 2 }, { x: 0, y: 8 }, square)).toBe(true);
    expect(segmentInsidePolygon({ x: 1, y: 1 }, { x: 15, y: 1 }, square)).toBe(false);
  });

  it("segmentInsidePolygon rejects exit-and-reenter across a concave notch", () => {
    const lShape = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 10 },
      { x: 0, y: 10 },
    ];
    // Both ends inside, but the segment passes through the notch (x>5, y>5).
    expect(segmentInsidePolygon({ x: 2, y: 8 }, { x: 9, y: 3 }, lShape)).toBe(false);
    expect(segmentInsidePolygon({ x: 2, y: 8 }, { x: 2, y: 2 }, lShape)).toBe(true);
  });
});

describe("circleToPolygon", () => {
  it("circumscribes the circle: every edge midpoint is at distance >= r", () => {
    const c = { x: 3, y: -2 };
    const poly = circleToPolygon(c, 18, 12);
    expect(poly).toHaveLength(12);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const d = Math.hypot(mid.x - c.x, mid.y - c.y);
      expect(d).toBeGreaterThanOrEqual(18 - 1e-9);
      // Vertices sit at r/cos(pi/n) ~ 18.64 m.
      expect(Math.hypot(a.x - c.x, a.y - c.y)).toBeCloseTo(18 / Math.cos(Math.PI / 12), 9);
    }
    // Centre is inside the circumscribed polygon.
    expect(pointInPolygon(c, poly)).toBe(true);
  });
});

describe("inflatePolygon", () => {
  it("offsets a rectangle outward by the margin (miter joins)", () => {
    const grown = inflatePolygon(square, 2);
    expect(grown).toHaveLength(4);
    expect(grown[0]).toEqual({ x: -2, y: -2 });
    expect(grown[1]).toEqual({ x: 12, y: -2 });
    expect(grown[2]).toEqual({ x: 12, y: 12 });
    expect(grown[3]).toEqual({ x: -2, y: 12 });
  });

  it("shrinks with a negative margin (geofence shrink)", () => {
    const shrunk = inflatePolygon(square, -3);
    expect(shrunk[0]).toEqual({ x: 3, y: 3 });
    expect(shrunk[2]).toEqual({ x: 7, y: 7 });
  });

  it("returns one vertex per input vertex for concave input", () => {
    const lShape = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 10 },
      { x: 0, y: 10 },
    ];
    const grown = inflatePolygon(lShape, 1);
    expect(grown).toHaveLength(6);
    // Outer corner (0,0) moves diagonally out by the miter.
    expect(grown[0]!.x).toBeCloseTo(-1, 9);
    expect(grown[0]!.y).toBeCloseTo(-1, 9);
  });

  it("caps the miter at 2x margin on a sharp spike", () => {
    const spike = [
      { x: 0, y: 0 },
      { x: 10, y: 1 },
      { x: 0, y: 2 },
    ];
    const grown = inflatePolygon(spike, 1);
    const tip = grown[1]!;
    const d = Math.hypot(tip.x - 10, tip.y - 1);
    expect(d).toBeLessThanOrEqual(2 + 1e-9);
  });
});
