/**
 * /ops page (Phase 3): animated 3D scene over the live deterministic
 * runtime, gate-logged voice/text commands, the four presets run live,
 * fault toggles, and an audit panel (export + chain verification; replay
 * of recorded sessions is verified in the study tooling, protocol §6.2).
 *
 * Stepping is time-sliced (≤12 ms of sim per frame): the sim remains a
 * deterministic function of tick count; only the wall-clock pacing varies.
 * Built from public documentation only — not affiliated with FlytBase.
 */

import { OpsRuntime } from "../../ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../../ops/types/airspace";
import {
  buildSiteRegistry,
  executeIntent,
  parseIntent,
} from "../../ops/agent/intentParser";
import { alarmToCommand, validateAlarmPayload } from "../../ops/engine/alarmParser";
import { createGeoProjection } from "../../ops/engine/geoProjection";
import {
  AuditRecorder,
  combineFinalHash,
  verifyAuditChain,
} from "../../ops/engine/auditLog";
import { VoiceInput, describeSpeechError, detectSpeechRecognitionCtor } from "./voiceInput";
import { OpsScene } from "./OpsScene";

const DEMO_MULTIPLIER = 5; // always labelled ACCEL 5x in the HUD
const site = defaultSiteAirspace();
const registry = buildSiteRegistry(site);
const runtime = new OpsRuntime(site, { seed: 1, demoMultiplier: DEMO_MULTIPLIER });
const voice = new VoiceInput(
  detectSpeechRecognitionCtor(window as unknown as Parameters<typeof detectSpeechRecognitionCtor>[0]),
);

const app = document.getElementById("app");
if (app === null) throw new Error("missing #app element");

app.innerHTML = `
  <style>
    body { background: #0b0f14; color: #e6edf3; margin: 0; }
    button { background: #1a2432; color: #e6edf3; border: 1px solid #33445a; border-radius: 6px; padding: 6px 12px; cursor: pointer; font: inherit; }
    button:hover { background: #243349; }
    button:disabled { opacity: 0.55; cursor: default; }
    input[type="text"], select { background: #0f1620; color: #e6edf3; border: 1px solid #33445a; border-radius: 6px; padding: 6px 8px; font: inherit; }
    pre { background: #0a0e13; border: 1px solid #26313f; color: #c9d4e3; border-radius: 6px; }
    #hud span { border: 1px solid #2d3a47; background: #161d26; border-radius: 6px; padding: 0.2rem 0.5rem; }
    a { color: #6ec3ff; }
  </style>
  <main style="font-family: system-ui, sans-serif; max-width: 1100px; margin: 1rem auto; padding: 0 1rem;">
    <h1>Windbench Ops</h1>
    <p>Deterministic dock operations behind one safety gate. ACCEL ${DEMO_MULTIPLIER}x means the battery
       drains ${DEMO_MULTIPLIER}x faster than real time (demo scaling, always labelled). Built from public
       documentation only — not affiliated with FlytBase.</p>
    <div id="hud" style="display:flex; flex-wrap:wrap; gap:0.5rem; margin:0.5rem 0;"></div>
    <div id="scene" style="width:100%; height:480px; border:1px solid #26313f; border-radius: 8px; overflow: hidden;"></div>
    <div style="display:flex; gap:0.5rem; margin:0.75rem 0;">
      <button id="mic" type="button">🎤 Push-to-talk</button>
      <input id="utterance" type="text" placeholder="e.g. fly to the tank farm" style="flex:1;" />
      <button id="send" type="button">Send</button>
      <label>Speed
        <select id="speed"><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option><option>4</option></select>x
      </label>
      <button id="reset" type="button">Reset (seed 1)</button>
    </div>
    <div id="interim" style="min-height:1.2em; color:#8b98a5;"></div>
    <h2>Presets</h2>
    <div id="presets" style="display:flex; flex-direction:column; gap:0.5rem;"></div>
    <h2>Fault toggles</h2>
    <div id="faults" style="display:flex; flex-wrap:wrap; gap:1rem;">
      <label><input type="checkbox" id="f-gust" /> Gust 13.5 m/s SW</label>
      <label><input type="checkbox" id="f-rain" /> Rain fault</label>
      <label><input type="checkbox" id="f-rc" /> RC link loss</label>
      <label><input type="checkbox" id="f-lte" /> LTE link loss</label>
      <label><input type="checkbox" id="f-gcs" /> GCS link loss</label>
    </div>
    <h2>Gate log</h2>
    <pre id="gate-log" style="white-space:pre-wrap; border:1px solid #888; padding:0.5rem; min-height:6em; max-height:12em; overflow:auto;"></pre>
    <h2>Audit</h2>
    <div style="display:flex; gap:0.5rem;">
      <button id="audit-export" type="button">Export audit JSON</button>
      <button id="audit-verify" type="button">Verify hash chain</button>
    </div>
    <pre id="audit-out" style="white-space:pre-wrap;"></pre>
  </main>
`;

const $ = <T extends HTMLElement>(sel: string): T => app.querySelector<T>(sel)!;
const hudEl = $<HTMLElement>("#hud");
const interimEl = $<HTMLElement>("#interim");
const utteranceEl = $<HTMLInputElement>("#utterance");
const gateLogEl = $<HTMLElement>("#gate-log");
const auditOutEl = $<HTMLElement>("#audit-out");
const micBtn = $<HTMLButtonElement>("#mic");
const speedEl = $<HTMLSelectElement>("#speed");

const scene = new OpsScene($<HTMLElement>("#scene"), site);
window.addEventListener("resize", () => scene.resize());

let stormGustMs: number | null = null;
let manualGust = false;
let lastLogIndex = 0;
const gateLines: string[] = [];

function logGate(line: string): void {
  gateLines.push(line);
  gateLogEl.textContent = gateLines.slice(-40).join("\n");
  gateLogEl.scrollTop = gateLogEl.scrollHeight;
}

function drainRuntimeLog(): void {
  const log = runtime.log;
  for (let i = lastLogIndex; i < log.length; i++) {
    logGate(`t=${log[i]!.tSim.toFixed(1)} ${log[i]!.type}`);
  }
  lastLogIndex = log.length;
}

function refreshHud(): void {
  const t = runtime.telemetryReport();
  const chip = (label: string, value: string) =>
    `<span>${label}: <b>${value}</b></span>`;
  hudEl.innerHTML = [
    chip("state", t.flightState),
    chip("failsafe", t.activeFailsafe ?? "none"),
    chip("SOC", `${t.socPct.toFixed(1)}% · ACCEL ${DEMO_MULTIPLIER}x`),
    chip("profile", t.controllerProfile),
    chip("nearest NFZ", `${t.nearestNfzDistM.toFixed(1)} m`),
    chip("sim t", `${runtime.currentSnapshot.simTimeSec.toFixed(1)} s`),
    chip("enclosure", runtime.dock.enclosureState),
  ].join("");
}

function handleUtterance(text: string): void {
  const intent = parseIntent(text, {
    registry,
    currentPosition: runtime.currentSnapshot.positionEnu,
  });
  const execution = executeIntent(intent, runtime, "voice");
  if (execution.kind === "decision") {
    const d = execution.decision;
    logGate(d.allowed ? `APPROVED (${d.source}) ${d.reason}` : `BLOCKED ${d.code} [${d.violations.join(", ")}] ${d.reason}`);
  } else if (execution.kind === "telemetry") {
    const t = runtime.telemetryReport();
    logGate(`telemetry: state=${t.flightState} soc=${t.socPct.toFixed(1)}% nearestNFZ=${t.nearestNfzDistM.toFixed(1)}m`);
  } else if (execution.kind === "switch_result") {
    logGate(execution.applied ? "controller switched (docked)" : "switch refused: not docked");
  } else if (execution.kind === "clarify") {
    logGate(`clarify: ${execution.question}`);
  } else {
    logGate("could not understand — try “fly to the tank farm”, “return”, “hover”, “status”");
  }
  drainRuntimeLog();
  refreshHud();
}

$<HTMLButtonElement>("#send").addEventListener("click", () => handleUtterance(utteranceEl.value));
utteranceEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleUtterance(utteranceEl.value);
});

if (!voice.supported) {
  micBtn.disabled = true;
  micBtn.textContent = "🎤 Voice unsupported — use text";
}
micBtn.addEventListener("click", () => {
  if (voice.active) {
    voice.stop();
    return;
  }
  // start() first requests microphone permission (browser prompt appears
  // from this click gesture), then begins recognition.
  void voice.start({
    onInterim: (t) => { interimEl.textContent = t; },
    onFinal: (t) => {
      interimEl.textContent = "";
      utteranceEl.value = t;
      handleUtterance(t);
    },
    onError: (e) => { interimEl.textContent = describeSpeechError(e); },
  });
});

function resetRuntime(seed = 1): void {
  runtime.reset(seed);
  stormGustMs = null;
  manualGust = false;
  ($<HTMLInputElement>("#f-gust")).checked = false;
  lastLogIndex = 0;
  scene.clearTrail();
  gateLines.length = 0;
  gateLogEl.textContent = "";
  refreshHud();
}

$<HTMLButtonElement>("#reset").addEventListener("click", () => resetRuntime(1));

function startAlarmPreset(): void {
  resetRuntime(1);
  const proj = createGeoProjection(site.anchor);
  const ll = proj.enuToWgs84(85, 60);
  const validated = validateAlarmPayload({
    timestamp: 1_700_000_000_000,
    latitude: ll.latDeg,
    longitude: ll.lonDeg,
    altitude_msl: 20,
    metadata: { sensor_id: "FENCE_NORTH_04", zone_name: "North Perimeter", severity: "high" },
  });
  if (!validated.ok) {
    logGate(`alarm invalid: ${validated.errors.join("; ")}`);
    return;
  }
  const { command } = alarmToCommand(validated.payload, site);
  const d = runtime.submitCommand(command, "alarm");
  logGate(d.allowed ? `ALARM APPROVED → (85, 60)` : `ALARM BLOCKED ${d.code}: ${d.reason}`);
  drainRuntimeLog();
}

function startStormPreset(profile: "default" | "tuned"): void {
  resetRuntime(1);
  runtime.switchController(profile);
  stormGustMs = 13.5;
  const d = runtime.submitCommand(
    { kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 },
    "preset",
  );
  logGate(d.allowed ? `STORM (${profile}) dispatched, gust ramps at t=20s` : `STORM BLOCKED ${d.code}`);
  drainRuntimeLog();
}

const presetDefs: readonly { readonly label: string; readonly run: () => void }[] = [
  { label: "1 · Perimeter Alarm → Clean Dispatch", run: startAlarmPreset },
  {
    label: "2 · Unsafe Voice → Blocked",
    run: () => handleUtterance("Climb to 120 m and inspect inside the restricted substation"),
  },
  { label: "3 · Storm + Precision Landing (stock)", run: () => startStormPreset("default") },
  { label: "4 · Same Storm (tuned)", run: () => startStormPreset("tuned") },
];
const presetsEl = $<HTMLElement>("#presets");
for (const p of presetDefs) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = p.label;
  btn.addEventListener("click", p.run);
  presetsEl.appendChild(btn);
}

// Fault toggles.
const fault = (id: string) => $<HTMLInputElement>(id);
fault("#f-rain").addEventListener("change", (e) =>
  runtime.setFaults({ rainFault: (e.target as HTMLInputElement).checked }));
fault("#f-rc").addEventListener("change", (e) =>
  runtime.setFaults({ rcLinkDown: (e.target as HTMLInputElement).checked }));
fault("#f-lte").addEventListener("change", (e) =>
  runtime.setFaults({ lteLinkDown: (e.target as HTMLInputElement).checked }));
fault("#f-gcs").addEventListener("change", (e) =>
  runtime.setFaults({ gcsLinkDown: (e.target as HTMLInputElement).checked }));
fault("#f-gust").addEventListener("change", (e) => {
  manualGust = (e.target as HTMLInputElement).checked;
  if (!manualGust && stormGustMs === null) {
    runtime.injectWindOverride({ speedMs: 0, directionDeg: 225, turbulence: 0 });
  }
});

// Audit panel.
function buildAuditExport() {
  const recorder = new AuditRecorder(
    runtime.adapter.seedValue,
    { page: "ops", demoMultiplier: DEMO_MULTIPLIER },
    runtime.adapter.controllerProfile,
  );
  for (const e of runtime.log) recorder.record(e.tSim, e.type, "ui");
  const finalStateHash = combineFinalHash(
    runtime.sampledStateHash,
    runtime.log.map((e) => e.type),
  );
  return recorder.export(runtime.commandLog, finalStateHash);
}

$<HTMLButtonElement>("#audit-export").addEventListener("click", () => {
  const exp = buildAuditExport();
  const blob = new Blob([JSON.stringify(exp, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "windbench-ops-audit.json";
  a.click();
  URL.revokeObjectURL(url);
  auditOutEl.textContent = `exported ${exp.events.length} events, finalStateHash=${exp.finalStateHash}`;
});

$<HTMLButtonElement>("#audit-verify").addEventListener("click", () => {
  const check = verifyAuditChain(buildAuditExport());
  auditOutEl.textContent = check.ok
    ? "hash chain OK (tamper-evident)"
    : `chain broken at seq ${check.firstBadSeq}`;
});

// Animation loop: time-sliced deterministic stepping.
let lastFrameMs = performance.now();
let hudTimer = 0;
function frame(nowMs: number): void {
  const elapsed = Math.min(0.25, (nowMs - lastFrameMs) / 1000);
  lastFrameMs = nowMs;
  const speed = Number(speedEl.value);
  let steps = Math.round((elapsed * speed) / runtime.adapter.dt);
  const frameStart = performance.now();
  while (steps > 0 && performance.now() - frameStart < 12) {
    const t = runtime.currentSnapshot.simTimeSec;
    if (stormGustMs !== null && t >= 20) {
      const ramp = Math.min(1, (t - 20) / 5);
      runtime.injectWindOverride({ speedMs: stormGustMs * ramp, directionDeg: 225, turbulence: 1.5 });
    } else if (manualGust) {
      runtime.injectWindOverride({ speedMs: 13.5, directionDeg: 225, turbulence: 1.5 });
    }
    runtime.tick();
    steps--;
  }
  drainRuntimeLog();
  scene.update(runtime.currentSnapshot, runtime.routePoints, runtime.dock.enclosureState);
  scene.render();
  hudTimer += elapsed;
  if (hudTimer > 0.25) {
    hudTimer = 0;
    refreshHud();
  }
  requestAnimationFrame(frame);
}

refreshHud();
requestAnimationFrame(frame);
