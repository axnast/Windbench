/**
 * NFZ-aware 2D router (protocol §4.3): visibility graph over inflated NFZ
 * vertices + Dijkstra with a binary heap. Zero dependencies, deterministic
 * (ties broken by node index). Plans at task altitude; altitude is the
 * caller's concern.
 */

import { enforcedZones, type AirspaceZone, type SiteAirspaceConfig, type Vec2 } from "../types/airspace";
import {
  circleToPolygon,
  distSegmentToZone,
  distToShape,
  inflatePolygon,
  pointInPolygon,
  segmentInsidePolygon,
  segmentIntersectsPolygon,
} from "./geometry";

export interface RouterOptions {
  /** Routing vertices sit on this inflated ring (m). */
  readonly safetyMarginM: number;
  /** Edges are tested against NFZs inflated by this smaller ring (m). */
  readonly edgeMarginM: number;
  /** Geofence is shrunk by this much for planning (m). */
  readonly fenceShrinkM: number;
}

/** DESIGN-CHOICE defaults (protocol §4.3). */
export const DEFAULT_ROUTER_OPTIONS: RouterOptions = {
  safetyMarginM: 4.0,
  edgeMarginM: 3.5,
  fenceShrinkM: 3,
};

export interface RouteResult {
  readonly found: boolean;
  /** Waypoints excluding start, including goal; empty when not found. */
  readonly waypoints: readonly Vec2[];
  readonly lengthM: number;
  /** Minimum segment clearance to any synced NFZ (uninflated). */
  readonly minClearanceM: number;
}

function zonePolygon(zone: AirspaceZone): readonly Vec2[] {
  return zone.shape.kind === "polygon"
    ? zone.shape.vertices
    : circleToPolygon(zone.shape.center, zone.shape.radiusM);
}

class MinHeap {
  readonly items: { readonly dist: number; readonly node: number }[] = [];

  push(dist: number, node: number): void {
    const items = this.items;
    items.push({ dist, node });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.less(i, parent)) {
        [items[i], items[parent]] = [items[parent]!, items[i]!];
        i = parent;
      } else break;
    }
  }

  pop(): { readonly dist: number; readonly node: number } | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && this.less(left, smallest)) smallest = left;
        if (right < items.length && this.less(right, smallest)) smallest = right;
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest]!, items[i]!];
        i = smallest;
      }
    }
    return top;
  }

  private less(a: number, b: number): boolean {
    const x = this.items[a]!;
    const y = this.items[b]!;
    if (x.dist !== y.dist) return x.dist < y.dist;
    return x.node < y.node;
  }
}

export function routeNfz(
  start: Vec2,
  goal: Vec2,
  config: SiteAirspaceConfig,
  options: RouterOptions = DEFAULT_ROUTER_OPTIONS,
): RouteResult {
  const { geofence, nfzs } = enforcedZones(config);

  if (Math.hypot(goal.x - start.x, goal.y - start.y) < 1e-9) {
    let clearance = Number.POSITIVE_INFINITY;
    for (const zone of nfzs) clearance = Math.min(clearance, distToShape(start, zone.shape));
    return {
      found: true,
      waypoints: [],
      lengthM: 0,
      minClearanceM: Number.isFinite(clearance) ? clearance : 0,
    };
  }

  const fencePoly: readonly Vec2[] | null =
    geofence !== null && geofence.shape.kind === "polygon"
      ? inflatePolygon(geofence.shape.vertices, -options.fenceShrinkM)
      : geofence !== null && geofence.shape.kind === "circle"
        ? inflatePolygon(circleToPolygon(geofence.shape.center, geofence.shape.radiusM), -options.fenceShrinkM)
        : null;

  const edgePolys = nfzs.map((z) => inflatePolygon(zonePolygon(z), options.edgeMarginM));
  const vertexPolys = nfzs.map((z) => inflatePolygon(zonePolygon(z), options.safetyMarginM));

  const nodes: Vec2[] = [start, goal];
  for (let zi = 0; zi < nfzs.length; zi++) {
    const poly = vertexPolys[zi]!;
    for (const v of poly) {
      if (fencePoly !== null && !pointInPolygon(v, fencePoly)) continue;
      let insideOther = false;
      for (let zj = 0; zj < nfzs.length; zj++) {
        if (zj === zi) continue;
        if (pointInPolygon(v, edgePolys[zj]!)) { insideOther = true; break; }
      }
      if (!insideOther) nodes.push(v);
    }
  }

  const n = nodes.length;
  const edgeOk = (i: number, j: number): boolean => {
    const a = nodes[i]!;
    const b = nodes[j]!;
    if (fencePoly !== null && !segmentInsidePolygon(a, b, fencePoly)) return false;
    for (const poly of edgePolys) {
      if (segmentIntersectsPolygon(a, b, poly)) return false;
    }
    return true;
  };

  const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const prev = new Array<number>(n).fill(-1);
  dist[0] = 0;
  const heap = new MinHeap();
  heap.push(0, 0);
  const settled = new Array<boolean>(n).fill(false);
  while (heap.items.length > 0) {
    const { dist: d, node: u } = heap.pop()!;
    if (settled[u]) continue;
    settled[u] = true;
    if (u === 1) break;
    for (let v = 0; v < n; v++) {
      if (v === u || settled[v]) continue;
      if (!edgeOk(u, v)) continue;
      const w = Math.hypot(nodes[v]!.x - nodes[u]!.x, nodes[v]!.y - nodes[u]!.y);
      const nd = d + w;
      // Strict improvement only: equal-cost paths keep the earlier node as
      // predecessor, which (with index-ordered relaxation) is deterministic.
      if (nd < dist[v]! - 1e-12) {
        dist[v] = nd;
        prev[v] = u;
        heap.push(nd, v);
      }
    }
  }

  if (!Number.isFinite(dist[1])) {
    return { found: false, waypoints: [], lengthM: Number.POSITIVE_INFINITY, minClearanceM: 0 };
  }

  const pathIdx: number[] = [];
  for (let cur = 1; cur !== -1; cur = prev[cur]!) pathIdx.push(cur);
  pathIdx.reverse();
  const waypoints = pathIdx.slice(1).map((i) => nodes[i]!);

  let minClearance = Number.POSITIVE_INFINITY;
  let cursor = start;
  for (const wp of waypoints) {
    for (const zone of nfzs) {
      minClearance = Math.min(minClearance, distSegmentToZone(cursor, wp, zone));
    }
    cursor = wp;
  }
  return {
    found: true,
    waypoints,
    lengthM: dist[1]!,
    minClearanceM: Number.isFinite(minClearance) ? minClearance : 0,
  };
}
