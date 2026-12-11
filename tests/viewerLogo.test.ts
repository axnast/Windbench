import { describe, expect, it } from "vitest";

import {
  WINDBENCH_LOGO_SVG,
  WINDBENCH_MARK_SVG,
  windbenchLogoDataUri,
} from "../src/viewer/ui/logo";

describe("brand logo", () => {
  it("is recreated as vector geometry, not an embedded raster", () => {
    for (const svg of [WINDBENCH_LOGO_SVG, WINDBENCH_MARK_SVG]) {
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).not.toContain("<image");
      expect(svg).not.toContain("data:image/png");
      expect(svg).not.toContain("base64");
    }
  });

  it("keeps the tile for the favicon and drops it for the header mark", () => {
    expect(WINDBENCH_LOGO_SVG).toContain("<rect");
    expect(WINDBENCH_MARK_SVG).not.toContain("<rect");
  });

  it("encodes the favicon as an SVG data URI", () => {
    const uri = windbenchLogoDataUri();
    const prefix = "data:image/svg+xml,";
    expect(uri.startsWith(prefix)).toBe(true);
    expect(decodeURIComponent(uri.slice(prefix.length))).toBe(WINDBENCH_LOGO_SVG);
  });
});
