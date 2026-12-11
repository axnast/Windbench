/**
 * Airframe smoke mission: `npm run simulate -- --config examples/quad.json`.
 *
 * Flies a 5 m hover then a 5 m +x step at 1 kHz with the default controller
 * parameters derived from that airframe, prints overshoot/settling and writes
 * out/<name>-simulate.csv. No tuning, no disturbances, no held-out seeds.
 */

import { mkdirSync, writeFileSync } from "node:fs";

import { defaultControllerParams } from "../src/core/control/controller";
import { runMission } from "../src/core/simulation/stepMission";
import { loadAirframe, safeAirframeName } from "./lib/airframeCli";
import { assertHoverable } from "../src/core/multirotor/config";

function configArgument(argv: readonly string[]): string {
  const index = argv.indexOf("--config");
  const path = index < 0 ? undefined : argv[index + 1];
  if (path === undefined || path.startsWith("--")) {
    throw new Error("usage: npm run simulate -- --config <airframe.json> (see examples/)");
  }
  return path;
}

const path = configArgument(process.argv.slice(2));
const { spec, config, configSha256 } = loadAirframe(path);
assertHoverable(config);
const params = defaultControllerParams(config);
const result = runMission(config, params);

const rows = [
  "t_s,phase,setpoint_x_m,setpoint_y_m,setpoint_z_m,x_m,y_m,z_m,error_m",
  ...result.rows.map((row) =>
    [
      row.t.toFixed(3),
      row.phase,
      ...row.setpoint.map((value) => value.toFixed(6)),
      ...row.position.map((value) => value.toFixed(6)),
      row.error.toFixed(6),
    ].join(","),
  ),
];
const output = `out/${safeAirframeName(spec.name)}-simulate.csv`;
mkdirSync("out", { recursive: true });
writeFileSync(output, `${rows.join("\n")}\n`, "utf8");

console.log(`airframe ${spec.name} (${spec.rotorCount} rotors), config sha256=${configSha256}`);
for (const phase of result.phases) {
  console.log(
    `${phase.name}: overshoot ${phase.overshoot.toFixed(4)} m | ` +
      `2% settling ${phase.settlingTime.toFixed(3)} s | final error ${phase.finalError.toFixed(4)} m`,
  );
}
console.log(`wrote ${output} (${result.rows.length} rows); default controller parameters, no tuning`);
