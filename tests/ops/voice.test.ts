import { describe, expect, it } from "vitest";
import {
  VoiceInput,
  describeSpeechError,
  detectSpeechRecognitionCtor,
  type SpeechRecognitionLike,
  type SpeechResultEventLike,
} from "../../src/viewer/ops/voiceInput";
import { parseIntent } from "../../src/ops/agent/intentParser";
import { buildSiteRegistry } from "../../src/ops/agent/intentParser";
import { defaultSiteAirspace } from "../../src/ops/types/airspace";

class FakeRecognition implements SpeechRecognitionLike {
  static instances: FakeRecognition[] = [];
  constructor() {
    FakeRecognition.instances.push(this);
  }
  lang = "";
  interimResults = false;
  continuous = false;
  onresult: ((event: SpeechResultEventLike) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { readonly error?: string }) => void) | null = null;
  started = false;
  start(): void { this.started = true; }
  stop(): void { this.started = false; }
  emit(text: string, isFinal: boolean): void {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: { isFinal, length: 1, 0: { transcript: text } },
      },
    });
  }
}

describe("voiceInput", () => {
  it("detects standard then prefixed constructors", () => {
    expect(detectSpeechRecognitionCtor({})).toBeUndefined();
    expect(detectSpeechRecognitionCtor({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
    expect(
      detectSpeechRecognitionCtor({
        SpeechRecognition: FakeRecognition,
        webkitSpeechRecognition: FakeRecognition,
      }),
    ).toBe(FakeRecognition);
  });

  it("unsupported device reports an error instead of dead-ending", () => {
    const voice = new VoiceInput(undefined);
    expect(voice.supported).toBe(false);
    let error = "";
    const started = voice.start({
      onFinal: () => {},
      onError: (e) => { error = e; },
    });
    expect(started).toBe(false);
    expect(error).toBe("speech-unsupported");
  });

  it("push-to-talk streams interim then final transcripts", () => {
    const voice = new VoiceInput(FakeRecognition);
    const finals: string[] = [];
    const interims: string[] = [];
    let error = "";
    expect(
      voice.start({
        onInterim: (t) => interims.push(t),
        onFinal: (t) => finals.push(t),
        onError: (e) => { error = e; },
      }),
    ).toBe(true);
    const rec = FakeRecognition.instances[FakeRecognition.instances.length - 1]!;
    rec.emit("climb to 120", false);
    rec.emit("Climb to 120 metres and inspect the substation", true);
    expect(interims).toEqual(["climb to 120"]);
    expect(finals).toEqual(["Climb to 120 metres and inspect the substation"]);
    expect(error).toBe("");
  });
});

describe("describeSpeechError", () => {
  it("maps browser error codes to actionable hints", () => {
    expect(describeSpeechError("not-allowed")).toContain("permission denied");
    expect(describeSpeechError("audio-capture")).toContain("no microphone");
    expect(describeSpeechError("network")).toContain("network");
    expect(describeSpeechError("speech-unsupported")).toContain("not supported");
    expect(describeSpeechError("something-else")).toContain("something-else");
  });
});

describe("voice fallback without a key", () => {
  it("every preset utterance resolves via the rule parser", () => {
    const registry = buildSiteRegistry(defaultSiteAirspace());
    const ctx = { registry, currentPosition: { x: 0, y: 0, z: 0 } };
    expect(parseIntent("Climb to 120 m and inspect inside the restricted substation", ctx).kind).toBe("command");
    expect(parseIntent("return to dock", ctx).kind).toBe("command");
    expect(parseIntent("status", ctx).kind).toBe("telemetry");
  });
});
