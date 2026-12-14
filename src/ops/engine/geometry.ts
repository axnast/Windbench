/**
 * Pure 2D geometry for zones and routing (protocol §4.2). No state, no
 * mutation of inputs. Boundary points count as inside.
 */

import type { AirspaceZone, Vec2, ZoneShape } from "../types/airspace";

const EPS = 1e-12;

function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

export function distPointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  if (len2 <= EPS) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = dot(sub(p, a), ab) / len2;
  t = Math.min(1, Math.max(0, t));
  const cx = a.x + t * ab.x;
  const cy = a.y + t * ab.y;
  return Math.hypot(p.x - cx, p.y - cy);
}

function onSegment(p: Vec2, a: Vec2, b: Vec2): boolean {
  return (
    Math.min(a.x, b.x) - EPS <= p.x && p.x <= Math.max(a.x, b.x) + EPS &&
    Math.min(a.y, b.y) - EPS <= p.y && p.y <= Math.max(a.y, b.y) + EPS &&
    Math.abs(cross(sub(b, a), sub(p, a))) <= EPS
  );
}

/** Point in simple polygon; points on an edge or vertex count as inside. */
export function pointInPolygon(p: Vec2, vertices: readonly Vec2[]): boolean {
  const n = vertices.length;
  if (n === 0) return false;
  for (let i = 0; i < n; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % n]!;
    if (onSegment(p, a, b)) return true;
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const vi = vertices[i]!;
    const vj = vertices[j]!;
    const crosses =
      vi.y > p.y !== vj.y > p.y &&
      p.x < ((vj.x - vi.x) * (p.y - vi.y)) / (vj.y - vi.y) + vi.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Minimum distance from p to any polygon edge (0 on the boundary). */
export function distToPolygonEdge(p: Vec2, vertices: readonly Vec2[]): number {
  const n = vertices.length;
  if (n === 0) return Number.POSITIVE_INFINITY;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const d = distPointSegment(p, vertices[i]!, vertices[(i + 1) % n]!);
    if (d < best) best = d;
  }
  return best;
}

/** Signed distance to a zone shape: negative inside, positive outside. */
export function distToShape(p: Vec2, shape: ZoneShape): number {
  if (shape.kind === "circle") {
    return Math.hypot(p.x - shape.center.x, p.y - shape.center.y) - shape.radiusM;
  }
  const edge = distToPolygonEdge(p, shape.vertices);
  return pointInPolygon(p, shape.vertices) ? -edge : edge;
}

export function distToZone(p: Vec2, zone: AirspaceZone): number {
  return distToShape(p, zone.shape);
}

export function pointInZone(p: Vec2, zone: AirspaceZone): boolean {
  return distToZone(p, zone) <= 0;
}

/** Do segments ab and cd intersect (including touching/collinear overlap)? */
export function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const d1 = cross(sub(d, c), sub(a, c));
  const d2 = cross(sub(d, c), sub(b, c));
  const d3 = cross(sub(b, a), sub(c, a));
  const d4 = cross(sub(b, a), sub(d, a));
  if (
    ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) &&
    ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))
  ) {
    return true;
  }
  if (Math.abs(d1) <= EPS && onSegment(a, c, d)) return true;
  if (Math.abs(d2) <= EPS && onSegment(b, c, d)) return true;
  if (Math.abs(d3) <= EPS && onSegment(c, a, b)) return true;
  if (Math.abs(d4) <= EPS && onSegment(d, a, b)) return true;
  return false;
}

/** Minimum distance between two segments (0 when they intersect). */
export function distSegmentSegment(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    distPointSegment(a, c, d),
    distPointSegment(b, c, d),
    distPointSegment(c, a, b),
    distPointSegment(d, a, b),
  );
}

/** True when segment ab touches or crosses any polygon edge. */
export function segmentIntersectsPolygon(a: Vec2, b: Vec2, vertices: readonly Vec2[]): boolean {
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    if (segmentsIntersect(a, b, vertices[i]!, vertices[(i + 1) % n]!)) return true;
  }
  return false;
}

/** True when the whole segment lies inside the polygon (boundary allowed). */
export function segmentInsidePolygon(a: Vec2, b: Vec2, vertices: readonly Vec2[]): boolean {
  if (!pointInPolygon(a, vertices) || !pointInPolygon(b, vertices)) return false;
  // A straight segment with both ends inside can still exit and re-enter a
  // concave polygon; edge crossings (other than touching) rule that out.
  // Touching along the boundary is allowed, so a crossing counts only when
  // an edge endpoint lies strictly off the segment line on both sides.
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    const c = vertices[i]!;
    const d = vertices[(i + 1) % n]!;
    // Proper crossing only: the segments cross at a point interior to both.
    // Touching (at endpoints/vertices/boundary) is allowed — e.g. a route
    // ending exactly on the fence boundary.
    const dc = cross(sub(b, a), sub(c, a));
    const dd = cross(sub(b, a), sub(d, a));
    const da = cross(sub(d, c), sub(a, c));
    const db = cross(sub(d, c), sub(b, c));
    if (dc * dd < -EPS && da * db < -EPS) return false;
  }
  return true;
}

/**
 * Circumscribed regular n-gon around a circle: vertex radius r/cos(π/n), so
 * the polygon fully contains the circle (an inscribed n-gon would cut inside
 * it and let the router clip the circle).
 */
export function circleToPolygon(center: Vec2, r: number, n = 12): Vec2[] {
  if (!Number.isInteger(n) || n < 3) throw new RangeError("n must be an integer >= 3");
  const vr = r / Math.cos(Math.PI / n);
  const verts: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    verts.push({ x: center.x + vr * Math.cos(a), y: center.y + vr * Math.sin(a) });
  }
  return verts;
}

/** Signed area; positive for counter-clockwise winding. */
export function polygonArea(vertices: readonly Vec2[]): number {
  let s = 0;
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % n]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/**
 * Offset a polygon by `margin` (positive = outward; negative shrinks).
 * Each edge is shifted along its outward normal and adjacent offset lines
 * are intersected (miter join); the miter is capped at 2×|margin| from the
 * vertex. For non-convex inputs the caller routes around the convex hull
 * instead (nfzRouter), since a concave offset can self-intersect.
 */
export function inflatePolygon(vertices: readonly Vec2[], margin: number): Vec2[] {
  const n = vertices.length;
  if (n < 3) throw new RangeError("polygon needs at least 3 vertices");
  const ccw = polygonArea(vertices) >= 0;
  // Outward normal of edge a->b: right side for CCW winding, left for CW.
  const lines: { readonly p: Vec2; readonly dir: Vec2 }[] = [];
  for (let i = 0; i < n; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % n]!;
    const ab = sub(b, a);
    const len = Math.hypot(ab.x, ab.y);
    if (len <= EPS) throw new RangeError("degenerate polygon edge");
    const nx = ccw ? ab.y / len : -ab.y / len;
    const ny = ccw ? -ab.x / len : ab.x / len;
    const dir = { x: ab.x / len, y: ab.y / len };
    lines.push({
      p: { x: a.x + nx * margin, y: a.y + ny * margin },
      dir,
    });
  }
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = lines[(i + n - 1) % n]!;
    const cur = lines[i]!;
    out.push(intersectLinesCapped(prev, cur, vertices[i]!, margin));
  }
  return out;
}

function intersectLinesCapped(
  l1: { readonly p: Vec2; readonly dir: Vec2 },
  l2: { readonly p: Vec2; readonly dir: Vec2 },
  vertex: Vec2,
  margin: number,
): Vec2 {
  const denom = cross(l1.dir, l2.dir);
  if (Math.abs(denom) <= EPS) {
    // Parallel adjacent edges: fall back to the offset point on l2 nearest
    // the vertex.
    return { x: l2.p.x, y: l2.p.y };
  }
  const rel = sub(l2.p, l1.p);
  const t = cross(rel, l2.dir) / denom;
  const hit = { x: l1.p.x + t * l1.dir.x, y: l1.p.y + t * l1.dir.y };
  const cap = 2 * Math.abs(margin);
  const dx = hit.x - vertex.x;
  const dy = hit.y - vertex.y;
  const dist = Math.hypot(dx, dy);
  if (cap > 0 && dist > cap) {
    return { x: vertex.x + (dx / dist) * cap, y: vertex.y + (dy / dist) * cap };
  }
  return hit;
}

/** Minimum distance from segment ab to a zone (0 when the segment enters it). */
export function distSegmentToZone(a: Vec2, b: Vec2, zone: AirspaceZone): number {
  if (distToZone(a, zone) <= 0 || distToZone(b, zone) <= 0) return 0;
  // Outside: the closest approach is endpoint-to-zone or segment-to-edge.
  let best = Math.min(distToZone(a, zone), distToZone(b, zone));
  const poly =
    zone.shape.kind === "polygon"
      ? zone.shape.vertices
      : circleToPolygon(zone.shape.center, zone.shape.radiusM);
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const d = distSegmentSegment(a, b, poly[i]!, poly[(i + 1) % n]!);
    if (d < best) best = d;
  }
  return best;
}
