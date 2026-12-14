/**
 * /ops page (Phase 2 minimal surface): text/voice command bar through the
 * safety gate, the four presets, and a gate-decision log. The animated 3D
 * ops scene lands in Phase 3; storm presets here run the full synchronous
 * simulation (a few seconds) and report the outcome.
 */

import { OpsRuntime } from "../../ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../../ops/types/airspace";
import {
  buildSiteRegistry,
  executeIntent,
  parseIntent,
} from "../../ops/agent/intentParser";
import { PRESETS, runPreset, type PresetOutcome } from "../../ops/agent/presets";
import { VoiceInput, detectSpeechRecognitionCtor } from "./voiceInput";

const site = defaultSiteAirspace();
const registry = buildSiteRegistry(site);
const runtime = new OpsRuntime(site, { seed: 1 });
const voice = new VoiceInput(
  detectSpeechRecognitionCtor(window as unknown as Parameters<typeof detectSpeechRecognitionCtor>[0]),
);

const app = document.getElementById("app");
if (app === null) throw new Error("missing #app element");

app.innerHTML = `
  <main style="font-family: system-ui, sans-serif; max-width: 860px; margin: 2rem auto; padding: 0 1rem;">
    <h1>Windbench Ops</h1>
    <p>Deterministic dock-operations layer. Every command passes the safety gate.
       Built from public documentation only — not affiliated with FlytBase.</p>
    <div id="status" style="margin: 1rem 0; padding: 0.5rem; border: 1px solid #888;"></div>
    <div style="display: flex; gap: 0.5rem; margin-bottom: 0.5rem;">
      <button id="mic" type="button">🎤 Push-to-talk</button>
      <input id="utterance" type="text" placeholder="e.g. fly to the tank farm" style="flex: 1;" />
      <button id="send" type="button">Send</button>
    </div>
    <div id="interim" style="min-height: 1.2em; color: #555;"></div>
    <h2>Presets</h2>
    <div id="presets" style="display: flex; flex-direction: column; gap: 0.5rem;"></div>
    <p style="color: #555;">Storm presets (3–4) run the full 300 s simulation synchronously — expect a few seconds of busy page.</p>
    <h2>Gate log</h2>
    <pre id="gate-log" style="white-space: pre-wrap; border: 1px solid #888; padding: 0.5rem; min-height: 6em;"></pre>
    <h2>Last outcome</h2>
    <pre id="outcome" style="white-space: pre-wrap;"></pre>
  </main>
`;

const statusEl = app.querySelector<HTMLElement>("#status")!;
const interimEl = app.querySelector<HTMLElement>("#interim")!;
const utteranceEl = app.querySelector<HTMLInputElement>("#utterance")!;
const gateLogEl = app.querySelector<HTMLElement>("#gate-log")!;
const outcomeEl = app.querySelector<HTMLElement>("#outcome")!;
const micBtn = app.querySelector<HTMLButtonElement>("#mic")!;
const sendBtn = app.querySelector<HTMLButtonElement>("#send")!;
const presetsEl = app.querySelector<HTMLElement>("#presets")!;

const gateLines: string[] = [];

function refreshStatus(): void {
  const s = runtime.currentSnapshot;
  const t = runtime.telemetryReport();
  statusEl.textContent =
    `state=${t.flightState} profile=${t.controllerProfile} soc=${t.socPct.toFixed(1)}% ` +
    `pos=(${s.positionEnu.x.toFixed(1)}, ${s.positionEnu.y.toFixed(1)}, ${s.positionEnu.z.toFixed(1)})`;
}

function logGate(line: string): void {
  gateLines.push(line);
  gateLogEl.textContent = gateLines.slice(-30).join("\n");
}

function handleUtterance(text: string): void {
  const intent = parseIntent(text, {
    registry,
    currentPosition: runtime.currentSnapshot.positionEnu,
  });
  const execution = executeIntent(intent, runtime, "voice");
  if (execution.kind === "decision") {
    const d = execution.decision;
    logGate(
      d.allowed
        ? `APPROVED (${d.source}) ${d.reason}`
        : `BLOCKED ${d.code} [${d.violations.join(", ")}] ${d.reason}`,
    );
    if (d.allowed && d.sanitized !== undefined) {
      runtime.runSteps(2000);
    }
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
  refreshStatus();
}

sendBtn.addEventListener("click", () => {
  handleUtterance(utteranceEl.value);
});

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
  voice.start({
    onInterim: (t) => {
      interimEl.textContent = t;
    },
    onFinal: (t) => {
      interimEl.textContent = "";
      utteranceEl.value = t;
      handleUtterance(t);
    },
    onError: (e) => {
      interimEl.textContent = `voice error: ${e} — type instead`;
    },
  });
});

for (const preset of PRESETS) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = preset.label;
  btn.title = preset.description;
  btn.addEventListener("click", () => {
    outcomeEl.textContent = `running ${preset.label} …`;
    // Synchronous by design in Phase 2 (see header note).
    const outcome: PresetOutcome = runPreset(preset.id, runtime, site, { seed: 1, gustMs: 13.5 });
    for (const d of outcome.decisions) {
      logGate(`${d.allowed ? "APPROVED" : "BLOCKED " + d.code} (${d.source}) ${d.reason}`);
    }
    outcomeEl.textContent = JSON.stringify(
      {
        preset: outcome.id,
        seed: outcome.seed,
        profile: outcome.profile,
        finalState: outcome.finalState,
        finalPosition: outcome.finalPosition,
        finalErrorM: outcome.finalErrorM,
        minNfzClearanceM: outcome.minNfzClearanceM,
        dockLanding: outcome.dockLanding,
        rtslFallback: outcome.rtslFallback,
      },
      null,
      2,
    );
    refreshStatus();
  });
  presetsEl.appendChild(btn);
}

refreshStatus();
