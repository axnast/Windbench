/**
 * Web Speech voice input (protocol §5.7): push-to-talk, interim transcript,
 * en-IN. Unsupported/mic-denied surfaces an error and the caller falls back
 * to the text box — never a dead end. No DOM access at module load, so the
 * pure helpers are unit-testable in Node.
 */

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { readonly error?: string }) => void) | null;
  start(): void;
  stop(): void;
}

export interface SpeechResultAlternateLike {
  readonly transcript: string;
}

export interface SpeechResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechResultAlternateLike | undefined;
}

export interface SpeechResultEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: SpeechResultLike | undefined;
  };
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface RecognitionWindow {
  readonly SpeechRecognition?: unknown;
  readonly webkitSpeechRecognition?: unknown;
}

/** The standard-prefixed constructor, or undefined when unsupported. */
export function detectSpeechRecognitionCtor(win: RecognitionWindow): SpeechRecognitionCtor | undefined {
  const ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as SpeechRecognitionCtor) : undefined;
}

export interface VoiceCallbacks {
  readonly onInterim?: (text: string) => void;
  readonly onFinal: (text: string) => void;
  readonly onError?: (error: string) => void;
  readonly onEnd?: () => void;
}

/** Human-readable hint for a SpeechRecognition error code. */
export function describeSpeechError(error: string): string {
  switch (error) {
    case "not-allowed":
      return "microphone permission denied — allow microphone access for this site (padlock icon → Microphone → Allow), or type instead";
    case "audio-capture":
      return "no microphone available — type instead";
    case "network":
      return "speech service network error — type instead";
    case "speech-unsupported":
      return "voice not supported in this browser — type instead";
    default:
      return `voice error: ${error} — type instead`;
  }
}

export interface MediaDevicesLike {
  getUserMedia(constraints: { readonly audio: boolean }): Promise<{
    getTracks(): readonly { stop(): void }[];
  }>;
}

export class VoiceInput {
  private recognition: SpeechRecognitionLike | null = null;

  constructor(
    private readonly ctor: SpeechRecognitionCtor | undefined,
    /** Injectable for tests; undefined = use navigator.mediaDevices if present, null = skip the permission request. */
    private readonly mediaDevices: MediaDevicesLike | null | undefined = undefined,
  ) {}

  get supported(): boolean {
    return this.ctor !== undefined;
  }

  get active(): boolean {
    return this.recognition !== null;
  }

  /**
   * Ask for microphone permission first (must be called from a user
   * gesture, e.g. the push-to-talk click, so the browser shows its prompt),
   * then begin one recognition utterance. Without this step, a site with
   * no prior grant fails silently with a browser "not-allowed" error and
   * never prompts. Returns false when unsupported or permission refused.
   */
  async start(callbacks: VoiceCallbacks): Promise<boolean> {
    if (this.ctor === undefined) {
      callbacks.onError?.("speech-unsupported");
      return false;
    }
    const granted = await this.requestMicrophonePermission(callbacks);
    if (!granted) return false;
    this.stop();
    const rec = new this.ctor();
    this.recognition = rec;
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (event) => {
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result === undefined || result[0] === undefined) continue;
        if (result.isFinal) final += result[0].transcript;
        else interim += result[0].transcript;
      }
      if (interim.length > 0) callbacks.onInterim?.(interim);
      if (final.length > 0) callbacks.onFinal(final.trim());
    };
    rec.onerror = (event) => {
      callbacks.onError?.(event.error ?? "speech-error");
      this.recognition = null;
    };
    rec.onend = () => {
      if (this.recognition === rec) this.recognition = null;
      callbacks.onEnd?.();
    };
    try {
      rec.start();
    } catch {
      this.recognition = null;
      callbacks.onError?.("speech-start-failed");
      return false;
    }
    return true;
  }

  private async requestMicrophonePermission(callbacks: VoiceCallbacks): Promise<boolean> {
    // globalThis access keeps this file compilable under the DOM-free core
    // tsconfig as well (tests import it from there).
    const nav = (globalThis as { navigator?: { mediaDevices?: MediaDevicesLike } }).navigator;
    const devices = this.mediaDevices ?? nav?.mediaDevices;
    if (devices === undefined || devices === null) {
      // No getUserMedia available: let the recognition itself surface any
      // permission problem as its own error event.
      return true;
    }
    try {
      const stream = await devices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      return true;
    } catch (e) {
      const name = (e as { name?: string } | null)?.name ?? "";
      callbacks.onError?.(
        name === "NotFoundError" || name === "OverconstrainedError" ? "audio-capture" : "not-allowed",
      );
      return false;
    }
  }

  stop(): void {
    if (this.recognition !== null) {
      try {
        this.recognition.stop();
      } catch {
        // Already stopped.
      }
      this.recognition = null;
    }
  }
}
