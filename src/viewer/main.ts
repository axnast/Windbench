/**
 * Viewer bootstrap: config → runner → Three.js scene + DOM controls.
 * Physics and control are imported from src/core only; this file wires input
 * and rendering, including bumpless live gain changes.
 */

import "./style.css";

import * as THREE from "three";

import { defaultControllerParams } from "../core/control/controller";
import type { ControllerParams, Setpoint } from "../core/control/types";
import { makeHex } from "../core/multirotor/config";
import { threeToCore } from "./coords";
import { createPlotsPanel } from "./plots/plotsPanel";
import { createAxisLegend } from "./scene/axisLegend";
import { createCameraRig } from "./scene/cameraRig";
import { buildDroneModel, updateDrone } from "./scene/drone";
import { createSetpointMarker } from "./scene/setpointMarker";
import { createViewerScene } from "./scene/scene";
import { createTrail, type TrailVisual } from "./scene/trail";
import { createWindArrow } from "./scene/windArrow";
import { bumplessKiChange as rescaleIntegrals } from "./sim/bumpless";
import {
  buildDisturbanceParams,
  buildViewerPlant,
  DEFAULT_VIEWER_DISTURBANCE,
  type ViewerDisturbanceSettings,
} from "./sim/disturbanceConfig";
import { positionErrorM } from "./sim/metrics";
import { DEFAULT_RC_MAPPING, gamepadStatusMessage, mapGamepad } from "./input/gamepad";
import { manualSetpoint } from "./sim/manual";
import { MISSIONS } from "./sim/mission";
import {
  advanceSimulation,
  applySavedViewerState,
  createSimulation,
  resetSimulation,
  selectMission,
  setManualSetpoint,
  setPaused,
  setSpeed,
  installPayload,
  stepOnce,
  withDisturbance,
  withTrailCapacity,
  type SimulationPlant,
} from "./sim/runner";
import { createControls, type ControlsView } from "./ui/controls";
import { installUrlSync, loadUrlState } from "./state/urlSync";
import { serializeViewerUrlState, type ViewerUrlStateV1 } from "./state/urlState";
import { createHud } from "./ui/hud";
import { windbenchLogoDataUri } from "./ui/logo";
import { SETPOINT_XY_LIMIT } from "./sim/constants";
import {
  applyParamValue,
  isKiSlider,
  type ParamKey,
} from "./ui/paramSpecs";
import {
  CUSTOM_PRESET_ID,
  presetParams,
  type PresetId,
} from "./ui/presets";

const app = document.querySelector<HTMLDivElement>("#app");
if (app === null) {
  throw new Error("Missing #app root element");
}

// The favicon is generated from the same vector mark as the header logo.
const favicon = document.createElement("link");
favicon.rel = "icon";
favicon.type = "image/svg+xml";
favicon.href = windbenchLogoDataUri();
document.head.append(favicon);

const initialUrl = loadUrlState();
const config = makeHex({ groundPlane: true });
const presetBase = defaultControllerParams(config);
let params: ControllerParams = initialUrl?.gains ?? presetBase;
let settings: ViewerDisturbanceSettings = initialUrl?.disturbance ?? DEFAULT_VIEWER_DISTURBANCE;
let plant: SimulationPlant = buildViewerPlant(config, params, settings);
const initialMission =
  initialUrl?.mission !== null && initialUrl?.mission !== undefined
    ? MISSIONS[initialUrl.mission]
    : MISSIONS.hover;
let state = createSimulation(
  plant, initialMission, initialUrl?.view.trailCapacity, buildDisturbanceParams(settings),
);
if (initialUrl !== null) {
  state = applySavedViewerState(state, initialUrl);
}
let activePreset: PresetId | "custom" = initialUrl?.preset ?? "m3-default";
let gamepadEnabled = false;

const viewer = createViewerScene(app);
const drone = buildDroneModel(config);
updateDrone(drone, state.multirotor, 0);
viewer.scene.add(drone.group);

let trail: TrailVisual = createTrail(state.trail.capacity);
viewer.scene.add(trail.line);
const marker = createSetpointMarker();
viewer.scene.add(marker.group);
const windArrow = createWindArrow();
viewer.scene.add(windArrow.group);
const legend = createAxisLegend(app);
const cameraRig = createCameraRig(
  viewer.camera,
  viewer.canvas,
  drone.group.position.clone(),
);

let follow = initialUrl?.view.follow ?? false;
let showAxes = initialUrl?.view.axes ?? true;
let lastTime = performance.now();
let lastStatusTime = 0;
let lastPlotsTime = 0;
/** Transient status messages are protected from the 100 ms status refresh. */
let statusHoldUntil = 0;
/** Last observed physical gamepad connection, for connect/disconnect messages. */
let gamepadConnected: boolean | null = null;

/** Shared live gain-change path; presets and sliders differ only in rescaling. */
function applyParams(next: ControllerParams, rescale: boolean): void {
  const oldParams = params;
  if (rescale) {
    state = { ...state, controller: rescaleIntegrals(state.controller, oldParams, next) };
  }
  params = next;
  plant = buildViewerPlant(config, params, settings);
  controls.setParams(params);
}

function currentUrlState(): ViewerUrlStateV1 {
  return {
    v: 1,
    mission: state.mission?.mission.id ?? null,
    speed: state.speed,
    setpoint: state.setpoint,
    preset: activePreset,
    gains: params,
    disturbance: settings,
    view: {
      follow,
      axes: showAxes,
      trailCapacity: state.trail.capacity,
    },
  };
}

let urlSync: { readonly notify: () => void } | null = null;
function notifyUrl(): void {
  urlSync?.notify();
}

const controls: ControlsView = createControls(app, params, {
  onMission(mission): void {
    state = selectMission(state, plant, mission);
    controls.setMission(mission.id);
    controls.setWaypoint(state.setpoint);
    notifyUrl();
  },
  onPause(paused): void {
    state = setPaused(state, paused);
    controls.setPaused(state.paused);
  },
  onStep(): void {
    if (!state.paused) {
      state = setPaused(state, true);
      controls.setPaused(true);
    }
    state = stepOnce(state, plant);
  },
  onReset(): void {
    state = resetSimulation(state, plant);
    controls.setMission(state.mission?.mission.id ?? null);
    controls.setWaypoint(state.setpoint);
    notifyUrl();
  },
  onSpeed(speed): void {
    state = setSpeed(state, speed);
    controls.setSpeed(state.speed);
    notifyUrl();
  },
  onAltitude(altitude): void {
    const setpoint: Setpoint = {
      position: [
        state.setpoint.position[0],
        state.setpoint.position[1],
        altitude,
      ],
      yaw: state.setpoint.yaw,
    };
    state = setManualSetpoint(state, setpoint);
    controls.setMission(null);
    controls.setWaypoint(setpoint);
    notifyUrl();
  },
  onYaw(yawRadians): void {
    const setpoint: Setpoint = {
      position: [
        state.setpoint.position[0],
        state.setpoint.position[1],
        state.setpoint.position[2],
      ],
      yaw: yawRadians,
    };
    state = setManualSetpoint(state, setpoint);
    controls.setMission(null);
    controls.setWaypoint(setpoint);
    notifyUrl();
  },
  onFollow(next): void {
    follow = next;
    controls.setFollow(follow);
    notifyUrl();
  },
  onShowAxes(visible): void {
    showAxes = visible;
    drone.axes.visible = showAxes;
    legend.setVisible(showAxes);
    controls.setShowAxes(showAxes);
    notifyUrl();
  },
  onTrailCapacity(capacity): void {
    viewer.scene.remove(trail.line);
    trail.dispose();
    state = withTrailCapacity(state, capacity);
    trail = createTrail(capacity);
    viewer.scene.add(trail.line);
    notifyUrl();
  },
  onSlider(id: ParamKey, value): void {
    const next = applyParamValue(params, id, value);
    // Keep ki·integral constant so the live change is bumpless.
    applyParams(next, isKiSlider(id));
    activePreset = CUSTOM_PRESET_ID;
    controls.setPreset(CUSTOM_PRESET_ID);
    notifyUrl();
  },
  onPreset(id: PresetId): void {
    applyParams(presetParams(presetBase, id), true);
    activePreset = id;
    controls.setPreset(id);
    notifyUrl();
  },
  onResetGains(): void {
    applyParams(presetBase, true);
    activePreset = "m3-default";
    controls.setPreset("m3-default");
    notifyUrl();
  },
  onDisturbance(next): void {
    settings = next;
    plant = buildViewerPlant(config, params, settings);
    state = withDisturbance(state, plant, buildDisturbanceParams(next));
    notifyUrl();
  },
  onPayload(payload): void {
    settings = { ...settings, payload };
    plant = buildViewerPlant(config, params, settings);
    state = installPayload(state, plant, buildDisturbanceParams(settings));
    notifyUrl();
  },
  onGamepad(enabled): void {
    gamepadEnabled = enabled;
    gamepadConnected = null;
    controls.setGamepad(enabled);
    // On enable, the next poll reports connected/disconnected; on disable,
    // say so directly.
    if (!enabled) flashStatus("Gamepad disabled");
  },
  onCopyLink(): void {
    const encoded = serializeViewerUrlState(currentUrlState());
    if (encoded === null) {
      flashStatus("Link too long");
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}#s=${encoded}`;
    void navigator.clipboard.writeText(url).then(
      () => flashStatus("Link copied"),
      () => flashStatus("Copy failed"),
    );
  },
});

urlSync = installUrlSync(currentUrlState, () => flashStatus("Link too long"));

/** Show a transient message; the periodic status line will not overwrite it. */
function flashStatus(text: string, holdMs = 2000): void {
  controls.setStatus(text);
  statusHoldUntil = performance.now() + holdMs;
}

// HUD and plots share a flex column so a taller HUD pushes the plots down
// instead of overlapping them.
const rightColumn = document.createElement("div");
rightColumn.id = "right-column";
app.appendChild(rightColumn);
const hud = createHud(rightColumn);
const plots = createPlotsPanel(rightColumn, config.motors.length);

controls.setMission(state.mission?.mission.id ?? null);
controls.setPaused(false);
controls.setSpeed(state.speed);
controls.setFollow(follow);
controls.setShowAxes(showAxes);
controls.setWaypoint(state.setpoint);
controls.setDisturbance(settings);
controls.setPreset(activePreset);
drone.axes.visible = showAxes;
legend.setVisible(showAxes);

// Click the ground plane to command a waypoint; dragging orbits the camera.
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const pointer = new THREE.Vector2();
let pointerDown: { readonly x: number; readonly y: number; readonly at: number } | null = null;
viewer.canvas.addEventListener("pointerdown", (event: PointerEvent): void => {
  pointerDown = { x: event.clientX, y: event.clientY, at: performance.now() };
});
viewer.canvas.addEventListener("pointerup", (event: PointerEvent): void => {
  if (pointerDown === null) return;
  const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
  const held = performance.now() - pointerDown.at;
  pointerDown = null;
  if (moved > 5 || held > 400) return;

  const rect = viewer.canvas.getBoundingClientRect();
  pointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointer, viewer.camera);
  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(groundPlane, hit) === null) return;
  const core = threeToCore([hit.x, hit.y, hit.z]);
  const { altitude, yawRadians } = controls.getWaypointInputs();
  const clamp = (value: number): number =>
    Math.min(SETPOINT_XY_LIMIT, Math.max(-SETPOINT_XY_LIMIT, value));
  const setpoint: Setpoint = {
    position: [clamp(core[0]), clamp(core[1]), altitude],
    yaw: yawRadians,
  };
  state = setManualSetpoint(state, setpoint);
  controls.setMission(null);
  controls.setWaypoint(setpoint);
  notifyUrl();
});

viewer.renderer.setAnimationLoop((timeMs: number): void => {
  const realDt = Math.min(0.25, Math.max(0, (timeMs - lastTime) / 1000));
  lastTime = timeMs;

  if (gamepadEnabled && realDt > 0) {
    const pad = navigator.getGamepads().find((entry) => entry !== null) ?? null;
    const connected = pad !== null;
    if (connected !== gamepadConnected) {
      gamepadConnected = connected;
      flashStatus(gamepadStatusMessage(connected));
    }
    const command = mapGamepad(
      {
        connected,
        id: pad?.id ?? "",
        axes: pad?.axes ? [...pad.axes] : [],
        buttons: pad?.buttons.map((button) => button.pressed) ?? [],
      },
      DEFAULT_RC_MAPPING,
    );
    if (command.active) {
      state = setManualSetpoint(state, manualSetpoint(state.setpoint, command, realDt));
      controls.setMission(null);
      // Debounced: the URL records the final setpoint once the sticks rest.
      notifyUrl();
    }
  }

  state = advanceSimulation(state, plant, realDt).state;
  updateDrone(drone, state.multirotor, state.paused ? 0 : realDt * state.speed);
  trail.update(state.trail);
  marker.update(state.setpoint, timeMs / 1000);
  windArrow.update(state.diagnostics?.wind ?? null, drone.group.position);
  cameraRig.update(drone.group.position, realDt, follow);

  // Status line and HUD read the same state sample from the same throttled
  // update, so their error values cannot be from different simulation frames.
  if (timeMs - lastStatusTime > 100) {
    lastStatusTime = timeMs;
    const sample = state;
    const missionName =
      sample.mission === null ? "Manual" : sample.mission.mission.name;
    const error = positionErrorM(
      sample.multirotor.body.position,
      sample.setpoint.position,
    );
    if (timeMs >= statusHoldUntil) {
      controls.setStatus(
        `${missionName} · ${sample.paused ? "paused" : `${sample.speed}×`} · ` +
          `t ${sample.simTime.toFixed(1)} s · |e| ${error.toFixed(2)} m`,
      );
    }
    hud.update(sample);
  }

  if (timeMs - lastPlotsTime > 33) {
    lastPlotsTime = timeMs;
    plots.update(state);
  }

  viewer.renderer.render(viewer.scene, viewer.camera);
});

window.addEventListener("resize", viewer.resize);

// A share link pasted into the address bar replaces the whole viewer state;
// a reload is the simplest way to start a fresh flight from it. The app's own
// history.replaceState calls do not fire hashchange.
window.addEventListener("hashchange", () => window.location.reload());

window.addEventListener("keydown", (event: KeyboardEvent): void => {
  if (
    event.repeat ||
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLSelectElement ||
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLButtonElement ||
    (event.target instanceof HTMLElement && event.target.isContentEditable)
  ) {
    return;
  }
  switch (event.code) {
    case "Space":
      event.preventDefault();
      state = setPaused(state, !state.paused);
      controls.setPaused(state.paused);
      break;
    case "KeyS":
      if (!state.paused) {
        state = setPaused(state, true);
        controls.setPaused(true);
      }
      state = stepOnce(state, plant);
      break;
    case "KeyR":
      state = resetSimulation(state, plant);
      controls.setMission(state.mission?.mission.id ?? null);
      controls.setWaypoint(state.setpoint);
      cameraRig.reset(drone.group.position.clone());
      break;
    case "KeyF":
      follow = !follow;
      controls.setFollow(follow);
      notifyUrl();
      break;
    case "KeyA":
      showAxes = !showAxes;
      drone.axes.visible = showAxes;
      legend.setVisible(showAxes);
      controls.setShowAxes(showAxes);
      notifyUrl();
      break;
    default:
      break;
  }
});
