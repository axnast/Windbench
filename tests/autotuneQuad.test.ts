import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const NAME = "quad-smoke-test";
const CHECKPOINT = `out/autotune_${NAME}_checkpoint.json`;
const HISTORY = `out/autotune_${NAME}_history.csv`;
const RESULT = `out/${NAME}-gains.json`;
const directory = mkdtempSync(join(tmpdir(), "airframe-smoke-"));
const configPath = join(directory, "quad.json");

function clean(): void {
  for (const path of [CHECKPOINT, HISTORY, RESULT]) rmSync(path, { force: true });
}

function run(extra: readonly string[]): void {
  execFileSync(
    process.execPath,
    [
      "--import", "tsx", "scripts/autotune.ts",
      "--config", configPath,
      "--out", RESULT,
      "--steps", "200",
      "--workers", "1",
      ...extra,
    ],
    { cwd: process.cwd(), encoding: "utf8", timeout: 120_000 },
  );
}

describe("quad autotune smoke run", () => {
  beforeAll(() => {
    const example = JSON.parse(readFileSync("examples/quad.json", "utf8")) as Record<string, unknown>;
    writeFileSync(configPath, JSON.stringify({ ...example, name: NAME }), "utf8");
    clean();
  });
  afterAll(() => {
    clean();
    rmSync(directory, { recursive: true, force: true });
  });

  it("is deterministic and resumable to a byte-identical result", () => {
    run(["--max-evals", "20"]);
    const onceResult = readFileSync(RESULT, "utf8");
    const onceHistory = readFileSync(HISTORY, "utf8");

    clean();
    run(["--max-evals", "10"]);
    run(["--resume", "--max-evals", "20"]);
    expect(readFileSync(RESULT, "utf8")).toBe(onceResult);
    expect(readFileSync(HISTORY, "utf8")).toBe(onceHistory);
  }, 120_000);
});
