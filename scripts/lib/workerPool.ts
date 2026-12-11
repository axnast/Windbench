/**
 * Minimal reusable worker pool for the batch scripts.
 *
 * Each worker is started once and receives one job at a time; every job must
 * answer with exactly one message. The caller interprets the messages (they
 * normally carry an id), so determinism is preserved by keying on that id
 * rather than on arrival order.
 */

import { Worker } from "node:worker_threads";

export interface WorkerPoolOptions {
  readonly workers: number;
  /** URL of the TypeScript worker module, loaded by tsxWorkerBootstrap. */
  readonly workerModule: string;
  /** Extra static workerData (must be structured-cloneable). */
  readonly workerData?: Record<string, unknown>;
  readonly jobs: readonly unknown[];
  readonly onMessage: (message: unknown) => void;
}

export function runWorkerPool(options: WorkerPoolOptions): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (!Number.isInteger(options.workers) || options.workers < 1) {
      throw new RangeError("worker count must be a positive integer");
    }
    const queue = [...options.jobs];
    const total = options.jobs.length;
    if (total === 0) {
      resolve();
      return;
    }
    let done = 0;
    let settled = false;
    const slots: { worker: Worker; busy: boolean }[] = [];

    const close = (): void => {
      for (const slot of slots) void slot.worker.terminate();
    };
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      close();
      reject(error);
    };
    const finish = (): void => {
      if (settled) return;
      settled = true;
      close();
      resolve();
    };
    const dispatch = (): void => {
      for (const slot of slots) {
        if (slot.busy) continue;
        const job = queue.shift();
        if (job === undefined) return;
        slot.busy = true;
        slot.worker.postMessage(job);
      }
    };

    for (let index = 0; index < options.workers; index++) {
      const worker = new Worker(
        new URL("./tsxWorkerBootstrap.mjs", import.meta.url),
        {
          workerData: {
            ...(options.workerData ?? {}),
            workerModule: options.workerModule,
          },
        },
      );
      const slot = { worker, busy: false };
      worker.on("message", (message: unknown) => {
        slot.busy = false;
        try {
          options.onMessage(message);
        } catch (error) {
          fail(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        done++;
        if (done === total) finish();
        else dispatch();
      });
      worker.on("error", (error: Error) => fail(error));
      worker.on("exit", (code) => {
        if (!settled) fail(new Error(`worker exited with code ${code}`));
      });
      slots.push(slot);
    }
    dispatch();
  });
}
