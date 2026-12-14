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

export class VoiceInput {
  private recognition: SpeechRecognitionLike | null = null;

  constructor(private readonly ctor: SpeechRecognitionCtor | undefined) {}

  get supported(): boolean {
    return this.ctor !== undefined;
  }

  get active(): boolean {
    return this.recognition !== null;
  }

  /** Begin one push-to-talk utterance. Returns false when unsupported. */
  start(callbacks: VoiceCallbacks): boolean {
    if (this.ctor === undefined) {
      callbacks.onError?.("speech-unsupported");
      return false;
    }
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
