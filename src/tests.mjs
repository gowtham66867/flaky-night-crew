// Running test files, and judging what the results mean.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const SKIP = new Set(["node_modules", ".git", "runs"]);

export function findTestFiles(root, dir = root) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : findTestFiles(root, path);
      return /\.test\.(mjs|cjs|js)$/.test(entry.name) ? [relative(root, path)] : [];
    })
    .sort((a, b) => a.localeCompare(b));
}

export function parseTap(output) {
  const results = [];
  for (const line of output.split("\n")) {
    const match = /^(not )?ok \d+ - (.*)$/.exec(line);
    if (match && !/# (SKIP|TODO)/i.test(match[2])) results.push({ name: match[2].trim(), passed: !match[1] });
  }
  return results;
}

export function runTestFile(root, file) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // set when we are ourselves run by node --test
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", file], { cwd: root, env, encoding: "utf8", timeout: 120_000 });
  const results = parseTap(run.stdout ?? "");
  if (run.status !== 0 && !results.some((r) => !r.passed)) results.push({ name: "(file did not finish)", passed: false });
  return results.map((result) => ({ file, ...result }));
}

export function runRound(root) {
  return findTestFiles(root).flatMap((file) => runTestFile(root, file));
}

// A test that sometimes passes and sometimes fails is flaky. One that always fails is broken.
export function classify(rounds) {
  const byTest = new Map();
  for (const { file, name, passed } of rounds.flat()) {
    const key = `${file} > ${name}`;
    const entry = byTest.get(key) ?? { file, name, passes: 0, fails: 0 };
    entry[passed ? "passes" : "fails"] += 1;
    byTest.set(key, entry);
  }
  return [...byTest.values()].map((entry) => ({ ...entry, verdict: verdictOf(entry) }));
}

function verdictOf({ passes, fails }) {
  if (fails === 0) return "stable";
  return passes === 0 ? "broken" : "flaky";
}

// Used to refuse "fixes" that make a test pass by checking less.
export function countChecks(root, file) {
  const source = readFileSync(join(root, file), "utf8");
  const count = (pattern) => (source.match(pattern) ?? []).length;
  return { tests: count(/\b(?:test|it)\(/g), asserts: count(/\bassert\b/g), skips: count(/\bskip\b|\btodo\b/g) };
}

export function isWeaker(before, after) {
  return after.tests < before.tests || after.asserts < before.asserts || after.skips > before.skips;
}
