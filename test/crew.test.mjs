import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { runShift } from "../src/crew.mjs";
import { classify, isWeaker, parseTap } from "../src/tests.mjs";

const temp = () => mkdtempSync(join(tmpdir(), "flaky-"));
// Fails on every second run, so the flaky verdict does not depend on luck.
function project() {
  const root = temp();
  writeFileSync(join(root, "a.test.mjs"), `import assert from "node:assert"; import {test} from "node:test"; import fs from "node:fs";
const n = fs.existsSync("n") ? Number(fs.readFileSync("n")) : 0; fs.writeFileSync("n", String(n + 1));
test("wobbly", () => assert.equal(n % 2, 0));
test("solid", () => assert.ok(true));\n`);
  return root;
}
const report = (dir) => readFileSync(join(dir, "morning-report.md"), "utf8");

test("tap lines are parsed and skipped tests ignored", () => {
  assert.deepEqual(parseTap("ok 1 - a\nnot ok 2 - b\nok 3 - c # SKIP"), [{ name: "a", passed: true }, { name: "b", passed: false }]);
});
test("mixed results are flaky, constant failures are broken", () => {
  const r = (name, passed) => ({ file: "f", name, passed });
  const verdicts = classify([[r("x", true), r("y", false)], [r("x", false), r("y", false)]]);
  assert.deepEqual(verdicts.map((v) => v.verdict), ["flaky", "broken"]);
});
test("removing an assertion counts as weaker", () => {
  assert.equal(isWeaker({ tests: 1, asserts: 2, skips: 0 }, { tests: 1, asserts: 1, skips: 0 }), true);
});
test("a real fix is verified", async () => {
  const root = project(); const dir = temp();
  const fixer = () => {
    const file = join(root, "a.test.mjs");
    writeFileSync(file, readFileSync(file, "utf8").replace("n % 2, 0", "n - n, 0"));
    return { status: "attempted" };
  };
  assert.equal((await runShift({ dir, root, rounds: 2, fix: true, fixer })).status, "succeeded");
  assert.match(report(dir), /wobbly: passed 2 of 2 reruns/);
});
test("a fix that deletes the check is rejected", async () => {
  const root = project(); const dir = temp();
  const fixer = () => {
    const file = join(root, "a.test.mjs");
    writeFileSync(file, readFileSync(file, "utf8").replace("assert.equal(n % 2, 0)", "true"));
    return { status: "attempted" };
  };
  await runShift({ dir, root, rounds: 2, fix: true, fixer });
  assert.match(report(dir), /wobbly: rejected, the change removed or skipped checks/);
});
test("pull the plug: a killed shift carries on without repeating finished rounds", async () => {
  const out = temp(); const dir = join(out, "cycle-1"); const logFile = join(dir, "night-shift.log");
  const args = ["src/cli.mjs", "--target", project(), "--out", out, "--rounds", "6"];
  const start = () => spawn(process.execPath, args, { cwd: resolve("."), stdio: "ignore" });
  const child = start();
  const exited = new Promise((done) => child.once("exit", (_, signal) => done(signal)));
  while (!existsSync(logFile) || !readFileSync(logFile, "utf8").includes("round 3: started")) await new Promise((r) => setTimeout(r, 5));
  child.kill("SIGKILL");
  assert.equal(await exited, "SIGKILL");
  const again = start();
  assert.equal(await new Promise((done) => again.once("exit", done)), 0);
  const log = readFileSync(logFile, "utf8");
  assert.match(log, /restarted: carrying on at scout_/);
  for (const round of [1, 2]) assert.equal(log.split(`round ${round}: started`).length - 1, 1);
  assert.match(report(dir), /restarted 1 time/);
});
