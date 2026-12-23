import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { logger, runShift } from "./crew.mjs";

const { values } = parseArgs({ options: {
  target: { type: "string", default: "demo" }, out: { type: "string", default: "runs/latest" },
  rounds: { type: "string", default: "5" }, hours: { type: "string", default: "0" },
  every: { type: "string", default: "15" }, fix: { type: "boolean", default: false }
} });
const number = (name, min) => {
  const value = Number(values[name]);
  if (!Number.isFinite(value) || value < min) throw new Error(`--${name} must be a number of at least ${min}`);
  return value;
};
const out = resolve(values.out);
const rounds = Math.floor(number("rounds", 2));
const hours = number("hours", 0);
const every = number("every", 0);
const log = logger(out);

// night.json remembers when the night ends and which cycle is running, so a restart keeps both.
const nightFile = join(out, "night.json");
const night = existsSync(nightFile) ? JSON.parse(readFileSync(nightFile, "utf8")) : { endsAt: Date.now() + hours * 3_600_000, cycle: 1 };
const save = () => writeFileSync(nightFile, JSON.stringify(night));
save();
do {
  const run = await runShift({ dir: join(out, `cycle-${night.cycle}`), root: resolve(values.target), rounds, fix: values.fix });
  log("system", `cycle ${night.cycle}: ${run.status}`);
  if (run.status !== "succeeded") { console.error(run.output); process.exitCode = 1; break; }
  night.cycle += 1;
  save();
  const wait = Math.min(every * 60_000, night.endsAt - Date.now());
  if (wait > 0) await sleep(wait);
} while (Date.now() < night.endsAt);
