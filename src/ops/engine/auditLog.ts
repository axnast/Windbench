/**
 * Hash-chained audit log + replay support (protocol §6). Deterministic:
 * FNV-1a 64-bit over canonical serializations; numbers quantized to 1e-6.
 * Bit-exactness is claimed only on the same JS engine.
 */

import type { CommandSource, OpsCommand } from "../types/commands";

export const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

export function fnv1a64(text: string, init: bigint = FNV_OFFSET_BASIS): bigint {
  let hash = init;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * FNV_PRIME) & MASK64;
  }
  return hash;
}

export function fnv1a64Hex(text: string, init: bigint = FNV_OFFSET_BASIS): string {
  return fnv1a64(text, init).toString(16).padStart(16, "0");
}

/** Canonical JSON: sorted keys, numbers quantized to 1e-6. */
export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    return String(Number(value.toFixed(6)));
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(",")}}`;
  }
  return "null";
}

export interface AuditEvent {
  readonly seq: number;
  readonly tSim: number;
  readonly type: string;
  readonly source: CommandSource;
  readonly code?: string;
  readonly payload: unknown;
  readonly prevHash: string;
  readonly hash: string;
}

export interface AuditExport {
  readonly version: 1;
  readonly seed: number;
  readonly config: unknown;
  readonly controller: string;
  readonly commands: readonly { readonly tSim: number; readonly source: CommandSource; readonly command: OpsCommand }[];
  readonly events: readonly AuditEvent[];
  readonly finalStateHash: string;
}

function eventHash(
  prevHash: string,
  seq: number,
  tSim: number,
  type: string,
  source: CommandSource,
  code: string | undefined,
  payload: unknown,
): string {
  return fnv1a64Hex(
    `${prevHash}|${seq}|${tSim.toFixed(6)}|${type}|${source}|${code ?? ""}|${canonicalStringify(payload)}`,
  );
}

export class AuditRecorder {
  private readonly events: AuditEvent[] = [];
  private lastHash = "0000000000000000";

  constructor(
    readonly seed: number,
    readonly config: unknown,
    readonly controller: string,
  ) {}

  record(
    tSim: number,
    type: string,
    source: CommandSource,
    code?: string,
    payload?: unknown,
  ): AuditEvent {
    const seq = this.events.length;
    const hash = eventHash(this.lastHash, seq, tSim, type, source, code, payload ?? null);
    const event: AuditEvent = {
      seq,
      tSim,
      type,
      source,
      ...(code !== undefined ? { code } : {}),
      payload: payload ?? null,
      prevHash: this.lastHash,
      hash,
    };
    this.events.push(event);
    this.lastHash = hash;
    return event;
  }

  export(
    commands: AuditExport["commands"],
    finalStateHash: string,
  ): AuditExport {
    return {
      version: 1,
      seed: this.seed,
      config: this.config,
      controller: this.controller,
      commands: [...commands],
      events: [...this.events],
      finalStateHash,
    };
  }
}

/** Recompute the chain; reports the first mismatched sequence number. */
export function verifyAuditChain(exp: AuditExport): { readonly ok: boolean; readonly firstBadSeq: number | null } {
  let prev = "0000000000000000";
  for (const e of exp.events) {
    if (e.prevHash !== prev) return { ok: false, firstBadSeq: e.seq };
    const expected = eventHash(e.prevHash, e.seq, e.tSim, e.type, e.source, e.code, e.payload);
    if (expected !== e.hash) return { ok: false, firstBadSeq: e.seq };
    prev = e.hash;
  }
  return { ok: true, firstBadSeq: null };
}

/** Final hash = sampled state hash combined with the event type stream. */
export function combineFinalHash(sampledStateHash: string, eventTypes: readonly string[]): string {
  return fnv1a64Hex(`${sampledStateHash}|${eventTypes.join(",")}`);
}
