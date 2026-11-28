// Node 20 does not register tsx's ESM hooks in worker threads when `--import
// tsx` is passed through execArgv: tsx's own guard registers only on the main
// thread for Node versions without `module.registerHooks`. Register explicitly
// in the worker, then load the real TypeScript worker module.
import { workerData } from "node:worker_threads";
import { register } from "tsx/esm/api";

register();

const { workerModule } = workerData;
if (typeof workerModule !== "string") {
  throw new TypeError("tsx worker bootstrap needs workerData.workerModule");
}
await import(workerModule);
