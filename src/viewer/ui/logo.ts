/**
 * The Windbench mark, recreated as vector geometry (no raster asset).
 *
 * A top-view quadcopter - four gapped rotor rings with hub dots and arms - over
 * a cyan "W" wind glyph with flow lines, plus landing gear. `LOGO_SVG` adds the
 * dark rounded tile used for the favicon; `MARK_SVG` is the bare mark for the
 * viewer header.
 */

const WHITE = "#f8fafc";
const CYAN = "#22d3ee";
const INK = "#0b1020";

const ROTORS = [
  { x: 20, y: 19, rotate: 92 },
  { x: 44, y: 19, rotate: 178 },
  { x: 20, y: 45, rotate: 358 },
  { x: 44, y: 45, rotate: 272 },
] as const;

/** Ring circumference for r = 7: 2π·7 ≈ 43.98; 33 + 10.98 leaves a ~90° gap. */
const RING_DASH = "33 10.98";

const MARK = [
  `<g fill="none" stroke="${WHITE}" stroke-width="3" stroke-linecap="round">`,
  `<path d="M20 19 L32 32 M44 19 L32 32 M20 45 L32 32 M44 45 L32 32"/>`,
  `</g>`,
  `<g fill="none" stroke="${WHITE}" stroke-width="2.4" stroke-linecap="round">`,
  ...ROTORS.map(
    (rotor) =>
      `<circle cx="${rotor.x}" cy="${rotor.y}" r="7" stroke-dasharray="${RING_DASH}" ` +
      `transform="rotate(${rotor.rotate} ${rotor.x} ${rotor.y})"/>`,
  ),
  `</g>`,
  `<g fill="${WHITE}">`,
  ...ROTORS.map((rotor) => `<circle cx="${rotor.x}" cy="${rotor.y}" r="2.4"/>`),
  `</g>`,
  `<path d="M22 51 V55 M42 51 V55 M16 55 H48" fill="none" stroke="${WHITE}" ` +
    `stroke-width="3" stroke-linecap="round"/>`,
  `<g fill="none" stroke="${CYAN}" stroke-width="2.2" stroke-linecap="round">`,
  `<path d="M7 25 H18 Q21 25 22.5 28"/>`,
  `<path d="M5 31 H21"/>`,
  `<path d="M7 37 H18 Q21 37 22.5 34"/>`,
  `<path d="M57 25 H46 Q43 25 41.5 28"/>`,
  `<path d="M59 31 H43"/>`,
  `<path d="M57 37 H46 Q43 37 41.5 34"/>`,
  `</g>`,
  `<path d="M24 27 L28 36 L32 29 L36 36 L40 27" fill="none" stroke="${CYAN}" ` +
    `stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  `<path d="M32 37 l1.8 3.2 h-3.6 z" fill="${CYAN}"/>`,
].join("");

function svg(tile: boolean): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" ` +
    `aria-label="Windbench">` +
    (tile ? `<rect width="64" height="64" rx="14" fill="${INK}"/>` : "") +
    MARK +
    `</svg>`
  );
}

/** The mark on its dark rounded tile (favicon, app icon). */
export const WINDBENCH_LOGO_SVG = svg(true);

/** The bare mark (viewer header). */
export const WINDBENCH_MARK_SVG = svg(false);

/** Data URI for the favicon, generated from the same vector source. */
export function windbenchLogoDataUri(): string {
  return `data:image/svg+xml,${encodeURIComponent(WINDBENCH_LOGO_SVG)}`;
}
