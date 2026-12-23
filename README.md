# Flaky Night Crew

An overnight crew that finds tests which fail at random, hands them to Tirion to fix, checks the fix and leaves you a morning report. It runs on [Omega](https://github.com/future-agi/omega).

## What the crew does

| Worker | Job |
| --- | --- |
| Scout | Runs every test once per round and saves the results |
| Triage | Sorts tests into flaky, broken every time, and stable |
| Fixer | Sends each flaky test to `tirion --prompt` (only with `--fix`) |
| Verifier | Reruns the tests, and rejects a fix that removes or skips checks |
| Reporter | Writes `morning-report.md` |

Each worker is a tool step in one Omega workflow. They follow fixed rules and use no language model; only Tirion does. Omega saves a checkpoint after every step.

## Run it

You need Node.js 22.18 or newer.

```bash
npm install
npm test
npm run shift                                   # a few seconds, on the sample tests in demo/
npm run shift -- --target ../my-project         # your own node:test project
npm run shift -- --target ../my-project --fix   # let Tirion edit it; commit your work first
npm run night                                   # 6.5 hours, one cycle every 15 minutes
```

Logs and reports go to `runs/`. To start afresh, pass a new `--out` folder.

## Pull the plug

Start `npm run night`, kill it in the middle of a round, then run the same command again. It carries on from the last saved step and keeps the original end time. The step that was running when it stopped runs again. `test/crew.test.mjs` tests this with a real `SIGKILL`.

## SonarQube

Import the repo in SonarQube Cloud, turn off Automatic Analysis, and add a `SONAR_TOKEN` secret on GitHub. Each push then runs the tests and the scan, and fails if the quality gate fails. Without the secret, only the tests run.

## Status and limits

- Written with Claude on 23 December 2026, **not with Tirion**.
- **No 6-hour run has been done.** `runs/` holds one short demo shift.
- The Tirion hand-off has been tested only with a stand-in, not with Tirion itself.
- No SonarQube analysis has been run.
- It supports only tests written with `node:test`, in `*.test.js`, `.mjs` or `.cjs` files.
- A rejected fix is reported but not undone.
- One of the sample tests in `demo/` is broken on purpose.
