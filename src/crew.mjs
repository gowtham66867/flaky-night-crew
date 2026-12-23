// The crew: an Omega workflow whose progress is checkpointed after every step.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, defineWorkflow, inputStep, outputStep, tool, toolStep } from "@future-agi/omega-core";
import { classify, countChecks, isWeaker, runRound } from "./tests.mjs";
import { renderReport } from "./report.mjs";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
function writeJson(path, value) {
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2));
  renameSync(`${path}.tmp`, path); // a kill mid-write leaves the previous file intact
}

export function logger(dir) {
  mkdirSync(dir, { recursive: true });
  return (who, message) => {
    const line = `${new Date().toISOString()} ${who.padEnd(8)} ${message}`;
    appendFileSync(join(dir, "night-shift.log"), `${line}\n`);
    console.log(line);
  };
}

export function askTirion(root, item) {
  const prompt = `The test "${item.name}" in ${item.file} is flaky: it failed ${item.fails} of ${item.passes + item.fails} runs with no code change. ` +
    "Find the cause and make it deterministic with the smallest change. Do not skip, delete or weaken any test or assertion.";
  const run = spawnSync("tirion", ["--prompt", prompt], { cwd: root, encoding: "utf8", timeout: 15 * 60_000 });
  if (run.error?.code === "ENOENT") return { status: "not attempted", detail: "Tirion is not installed" };
  return run.status === 0 ? { status: "attempted" } : { status: "failed", detail: `Tirion exited with ${run.status ?? run.signal}` };
}

function createTools({ dir, log, fixer }) {
  const roundFile = (n) => join(dir, `round-${n}.json`);
  return [
    tool({
      name: "scout", description: "Run every test once and record the results.",
      inputSchema: { root: "string", round: "number" },
      execute: ({ root, round }) => {
        log("scout", `round ${round}: started`);
        const results = runRound(root);
        writeJson(roundFile(round), results);
        const failed = results.filter((r) => !r.passed).length;
        log("scout", `round ${round}: ${results.length} tests, ${failed} failed`);
        return { round, total: results.length, failed };
      }
    }),
    tool({
      name: "triage", description: "Separate flaky tests from broken and stable ones.",
      inputSchema: { rounds: "number" },
      execute: ({ rounds }) => {
        const verdicts = classify(Array.from({ length: rounds }, (_, i) => readJson(roundFile(i + 1))));
        const of = (verdict) => verdicts.filter((v) => v.verdict === verdict).length;
        log("triage", `${of("flaky")} flaky, ${of("broken")} broken, ${of("stable")} stable`);
        return { verdicts };
      }
    }),
    tool({
      name: "fix", description: "Hand each flaky test to Tirion.",
      inputSchema: { root: "string", enabled: "boolean" },
      execute: ({ root, enabled, verdicts }) => {
        const flaky = verdicts.filter((v) => v.verdict === "flaky");
        return { fixes: flaky.map((item) => {
          const before = countChecks(root, item.file);
          const result = enabled ? fixer(root, item) : { status: "not attempted", detail: "fixing is off (run with --fix)" };
          log("fixer", `${item.name}: ${result.status}${result.detail ? ` (${result.detail})` : ""}`);
          return { file: item.file, name: item.name, before, ...result };
        }) };
      }
    }),
    tool({
      name: "verify", description: "Rerun the tests and refuse weakened ones.",
      inputSchema: { root: "string", rounds: "number" },
      execute: ({ root, rounds, fixes }) => {
        if (!fixes.some((f) => f.status === "attempted")) return { fixes };
        const verdicts = classify(Array.from({ length: rounds }, () => runRound(root)));
        return { fixes: fixes.map((fix) => {
          if (fix.status !== "attempted") return fix;
          const now = verdicts.find((v) => v.file === fix.file && v.name === fix.name);
          let status = now?.verdict === "stable" ? "verified" : "rejected";
          let detail = status === "verified" ? `passed ${rounds} of ${rounds} reruns` : "still failing or missing after the change";
          if (isWeaker(fix.before, countChecks(root, fix.file))) { status = "rejected"; detail = "the change removed or skipped checks"; }
          log("verifier", `${fix.name}: ${status} (${detail})`);
          return { ...fix, status, detail };
        }) };
      }
    }),
    tool({
      name: "report", description: "Write the morning report.",
      inputSchema: { rounds: "number" },
      execute: ({ rounds, verdicts, fixes }) => {
        const logText = readFileSync(join(dir, "night-shift.log"), "utf8");
        writeFileSync(join(dir, "morning-report.md"), renderReport({ rounds, verdicts, fixes, logText }));
        log("reporter", "morning report written");
        return { path: "morning-report.md" };
      }
    })
  ];
}

function nightWorkflow(rounds) {
  const scouts = Array.from({ length: rounds }, (_, i) =>
    toolStep(`scout_${i + 1}`, "scout", { arguments: { root: "{{input.root}}", round: i + 1 } }));
  return defineWorkflow({
    id: "flaky-night-crew", name: "Flaky night crew",
    steps: [
      inputStep(), ...scouts,
      toolStep("triage", "triage", { arguments: { rounds } }),
      toolStep("fix", "fix", { arguments: { root: "{{input.root}}", enabled: "{{input.fix}}", verdicts: "{{nodes.triage.content.verdicts}}" } }),
      toolStep("verify", "verify", { arguments: { root: "{{input.root}}", rounds, fixes: "{{nodes.fix.content.fixes}}" } }),
      toolStep("report", "report", { arguments: { rounds, verdicts: "{{nodes.triage.content.verdicts}}", fixes: "{{nodes.verify.content.fixes}}" } }),
      outputStep("final", { inputFrom: "nodes.report.content" })
    ]
  }).workflow;
}

// Starts a shift in `dir`, or carries on from its last checkpoint if one was interrupted.
export async function runShift({ dir, root, rounds = 5, fix = false, fixer = askTirion }) {
  const log = logger(dir);
  const file = join(dir, "checkpoint.json");
  const tools = new ToolRegistry();
  for (const definition of createTools({ dir, log, fixer })) tools.register(definition);
  const runner = new AgentWorkflowRunner({
    runtime: new OmegaRuntime({ tools, providers: new ProviderRegistry() }), agents: [],
    onEvent: (event) => {
      if (event.kind === "workflow.checkpointed") writeJson(file, { rounds, checkpoint: event.checkpoint });
    }
  });
  if (!existsSync(file)) {
    log("system", `shift started: ${rounds} rounds`);
    return runner.run(nightWorkflow(rounds), { input: { root, fix } });
  }
  const saved = readJson(file);
  log("system", `restarted: carrying on at ${saved.checkpoint.nextNodeIds.join(", ") || "the last failed step"}`);
  return runner.resume(nightWorkflow(saved.rounds), { input: saved.checkpoint.state.input }, { checkpoint: saved.checkpoint });
}
