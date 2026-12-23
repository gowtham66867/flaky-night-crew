export function renderReport({ rounds, verdicts, fixes, logText }) {
  const pick = (verdict) => verdicts.filter((v) => v.verdict === verdict);
  const times = logText.trim().split("\n").map((line) => Date.parse(line.slice(0, 24)));
  const minutes = ((times.at(-1) - times[0]) / 60_000).toFixed(1);
  const restarts = (logText.match(/ restarted: /g) ?? []).length;
  const list = (items, render) => (items.length ? items.map((item) => `- ${render(item)}`) : ["- None"]);
  const open = fixes.filter((f) => f.status !== "verified");
  return [
    "# Morning report", "",
    `${verdicts.length} tests, each run ${rounds} times. The shift lasted ${minutes} minutes and was restarted ${restarts} time(s).`, "",
    "## Flaky", ...list(pick("flaky"), (v) => `${v.name} (${v.file}): failed ${v.fails} of ${v.passes + v.fails}`), "",
    "## Broken every time", ...list(pick("broken"), (v) => `${v.name} (${v.file})`), "",
    "## Fixed and verified", ...list(fixes.filter((f) => f.status === "verified"), (f) => `${f.name}: ${f.detail}`), "",
    "## Needs you", ...list(open, (f) => `${f.name}: ${f.status}${f.detail ? `, ${f.detail}` : ""}`),
    ...pick("broken").map((v) => `- ${v.name}: always fails, so it needs a person`), "",
    `A test that failed 0 of ${rounds} runs could still be flaky. More rounds find rarer failures.`, ""
  ].join("\n");
}
