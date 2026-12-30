import { describe, expect, it } from "vitest";
import { makeHex } from "../../src/core/multirotor/config";
import { DockController } from "../../src/ops/engine/dockController";
import { envelopeParamsFromConfig } from "../../src/ops/engine/envelope";

const good = { horizontalErrorM: 0.1, rollRad: 0.01, pitchRad: -0.02 };
const bad = { horizontalErrorM: 2, rollRad: 0.3, pitchRad: 0.3 };

const envelope = envelopeParamsFromConfig(makeHex({ groundPlane: true }));
const rad = (deg: number): number => (deg * Math.PI) / 180;

describe("DockController enclosure", () => {
  it("opens after exactly the travel time", () => {
    const dock = new DockController();
    expect(dock.enclosureState).toBe("CLOSED");
    dock.requestOpen();
    expect(dock.enclosureState).toBe("OPENING");
    dock.update(3.9);
    expect(dock.enclosureState).toBe("OPENING");
    dock.update(0.1);
    expect(dock.enclosureState).toBe("OPEN");
    expect(dock.isOpen).toBe(true);
  });

  it("closes after the travel time", () => {
    const dock = new DockController();
    dock.requestOpen();
    dock.update(4);
    dock.requestClose();
    expect(dock.enclosureState).toBe("CLOSING");
    dock.update(4);
    expect(dock.enclosureState).toBe("CLOSED");
  });
});

describe("DockController.reset", () => {
  it("closes the enclosure and clears search state", () => {
    const dock = new DockController();
    dock.requestOpen();
    dock.update(4);
    expect(dock.enclosureState).toBe("OPEN");
    dock.enterPrecisionSearch();
    dock.update(0.5, good);
    dock.reset();
    expect(dock.enclosureState).toBe("CLOSED");
    expect(dock.inPrecisionSearch).toBe(false);
    expect(dock.lockSeconds).toBe(0);
    expect(dock.searchSeconds).toBe(0);
    expect(dock.precisionLocked).toBe(false);
  });
});

describe("DockController precision landing", () => {
  it("lock accumulates while in tolerance and achieves lock at 1.5 s", () => {
    const dock = new DockController();
    dock.enterPrecisionSearch();
    for (let i = 0; i < 14; i++) dock.update(0.1, good);
    expect(dock.precisionLocked).toBe(false);
    dock.update(0.1, good);
    expect(dock.precisionLocked).toBe(true);
  });

  it("lock decays at 2x rate when out of tolerance", () => {
    const dock = new DockController();
    dock.enterPrecisionSearch();
    for (let i = 0; i < 10; i++) dock.update(0.1, good); // 1.0 s lock
    expect(dock.lockSeconds).toBeCloseTo(1, 9);
    for (let i = 0; i < 5; i++) dock.update(0.1, bad); // decays 1.0 s worth
    expect(dock.lockSeconds).toBeCloseTo(0, 9);
  });

  it("large tilt blocks lock even at zero horizontal error", () => {
    const dock = new DockController();
    dock.enterPrecisionSearch();
    for (let i = 0; i < 20; i++) {
      dock.update(0.1, { horizontalErrorM: 0, rollRad: 0.2, pitchRad: 0 });
    }
    expect(dock.lockSeconds).toBe(0);
    expect(dock.precisionLocked).toBe(false);
  });

  it("timeout fires exactly past 8 s without lock", () => {
    const dock = new DockController();
    dock.enterPrecisionSearch();
    let timeout = false;
    for (let i = 0; i < 80; i++) {
      timeout = dock.update(0.1, bad).timeout;
      expect(timeout).toBe(false);
    }
    // 8.0 s reached, not fired; next tick passes 8 s.
    timeout = dock.update(0.1, bad).timeout;
    expect(timeout).toBe(true);
  });

  it("arrival radius gates entry to search", () => {
    const dock = new DockController();
    expect(dock.arrivedAtDock(3.0)).toBe(true);
    expect(dock.arrivedAtDock(3.01)).toBe(false);
  });

  it("search clock and lock do not accumulate above search altitude", () => {
    const dock = new DockController();
    dock.enterPrecisionSearch();
    for (let i = 0; i < 100; i++) {
      dock.update(0.1, { ...good, altitudeM: 40 });
    }
    expect(dock.searchSeconds).toBe(0);
    expect(dock.precisionLocked).toBe(false);
    dock.update(0.1, { ...good, altitudeM: 3 });
    expect(dock.searchSeconds).toBeCloseTo(0.1, 9);
  });
});

describe("DockController envelope-derived attitude gate", () => {
  it("without a wind estimate the gate is the calm-air floor (6 deg)", () => {
    const dock = new DockController(undefined, envelope);
    dock.enterPrecisionSearch();
    dock.update(0.1, good);
    expect(dock.lockTiltGateRad).toBeCloseTo(rad(6), 12);
  });

  it("admits a tilt the 9 m/s wind demands (14.7 deg) but a 6 deg cap rejected", () => {
    const dock = new DockController(undefined, envelope);
    dock.enterPrecisionSearch();
    const heeled = { horizontalErrorM: 0.05, rollRad: 0, pitchRad: rad(15) };
    for (let i = 0; i < 20; i++) dock.update(0.1, { ...heeled, windEstimateMs: 9 });
    expect(dock.lockTiltGateRad).toBeCloseTo(rad(16.73), 1);
    expect(dock.precisionLocked).toBe(true);
  });

  it("still rejects a tilt well beyond what the wind demands", () => {
    const dock = new DockController(undefined, envelope);
    dock.enterPrecisionSearch();
    const excessive = { horizontalErrorM: 0.05, rollRad: 0, pitchRad: rad(25) };
    for (let i = 0; i < 20; i++) dock.update(0.1, { ...excessive, windEstimateMs: 9 });
    expect(dock.precisionLocked).toBe(false);
    expect(dock.lockSeconds).toBe(0);
  });

  it("widens monotonically with the wind estimate", () => {
    const dock = new DockController(undefined, envelope);
    dock.enterPrecisionSearch();
    const gates: number[] = [];
    for (const w of [0, 3, 6, 9, 12]) {
      dock.update(0.1, { ...good, windEstimateMs: w });
      gates.push(dock.lockTiltGateRad);
    }
    for (let i = 1; i < gates.length; i++) expect(gates[i]!).toBeGreaterThanOrEqual(gates[i - 1]!);
    expect(gates[4]!).toBeGreaterThan(gates[0]!);
  });

  it("a 6 deg cap would have rejected the 9 m/s heel; the gate does not", () => {
    const capped = new DockController(
      { ...new DockController().configValues },
      envelope,
    );
    // The gate in force is the derived one; compare against a 6 deg fixed cap.
    capped.enterPrecisionSearch();
    capped.update(0.1, { horizontalErrorM: 0.05, rollRad: rad(15), pitchRad: 0, windEstimateMs: 9 });
    expect(capped.lockTiltGateRad).toBeGreaterThan(rad(6));
  });
});
