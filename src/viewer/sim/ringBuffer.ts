/**
 * Fixed-capacity ring buffer with explicit, immutable state. No DOM, classes
 * or hidden mutation: every operation returns a new buffer.
 *
 * Storage is chunked: a push copies one small chunk plus the chunk index
 * instead of the whole capacity, while old buffers keep sharing the untouched
 * chunks (so earlier snapshots never change).
 */

const CHUNK_SIZE = 64;

export interface RingBufferState<T> {
  /** Fixed-size chunks; only the first `capacity` logical slots are used. */
  readonly chunks: readonly (readonly (T | undefined)[])[];
  readonly capacity: number;
  /** Index of the oldest element. */
  readonly start: number;
  readonly length: number;
}

function assertCapacity(capacity: number): void {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new RangeError("ring buffer capacity must be a positive integer");
  }
}

/** A fresh, empty buffer. */
export function createRingBuffer<T>(capacity: number): RingBufferState<T> {
  assertCapacity(capacity);
  const chunks = Array.from(
    { length: Math.ceil(capacity / CHUNK_SIZE) },
    () => new Array<T | undefined>(CHUNK_SIZE),
  );
  return {
    chunks,
    capacity,
    start: 0,
    length: 0,
  };
}

/** Element `offset` steps after the oldest one, or undefined when out of range. */
export function ringAt<T>(
  buffer: RingBufferState<T>,
  offset: number,
): T | undefined {
  if (offset < 0 || offset >= buffer.length) return undefined;
  const index = (buffer.start + offset) % buffer.capacity;
  return buffer.chunks[Math.floor(index / CHUNK_SIZE)]?.[index % CHUNK_SIZE];
}

/** Push `value`, overwriting the oldest item when full. */
export function ringPush<T>(
  buffer: RingBufferState<T>,
  value: T,
): RingBufferState<T> {
  const { capacity, start, length, chunks } = buffer;
  const full = length === capacity;
  const index = full ? start : (start + length) % capacity;
  const chunkIndex = Math.floor(index / CHUNK_SIZE);
  const offset = index % CHUNK_SIZE;

  const nextChunks = chunks.slice();
  const nextChunk = (chunks[chunkIndex] ?? new Array<T | undefined>(CHUNK_SIZE)).slice();
  nextChunk[offset] = value;
  nextChunks[chunkIndex] = nextChunk;

  return {
    chunks: nextChunks,
    capacity,
    start: full ? (start + 1) % capacity : start,
    length: full ? capacity : length + 1,
  };
}

/** Oldest-to-newest copy of the live elements. */
export function ringToArray<T>(buffer: RingBufferState<T>): readonly T[] {
  const result: T[] = [];
  for (let offset = 0; offset < buffer.length; offset++) {
    const value = ringAt(buffer, offset);
    if (value === undefined) {
      throw new Error("ring buffer contains an undefined element");
    }
    result.push(value);
  }
  return result;
}

/** A fresh empty buffer with the same capacity. */
export function ringClear<T>(buffer: RingBufferState<T>): RingBufferState<T> {
  return createRingBuffer<T>(buffer.capacity);
}
