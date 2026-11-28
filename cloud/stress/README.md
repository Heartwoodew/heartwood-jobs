# CallUp stress, functional and independence suites

Everything runs on the local Firebase emulators (Auth, Firestore, Storage). The production rules
(`cloud/firestore.production.rules`, `cloud/production/storage.rules`) are loaded into them. Nothing is deployed.
No production project is ever touched. You don't need a Firebase login or any secrets.

## Run it

```sh
cd cloud
npm ci && (cd functions && npm ci)      # once
npm run stress -- --tier smoke          # about 1 minute
npm run stress -- --tier medium         # about 3 minutes
npm run stress -- --tier heavy          # about 8 minutes (32k docs)
```

You need Node 20 or later and Java 11 or later for the emulators. The emulator jars download on the first run.

Options:
- `--out DIR`: where to write `results-<tier>.json` and `REPORT.md`. Defaults to `stress/results/`, which git ignores.
- `--only a,b`: run only some scenarios. The choices are timesheets, jobsDispatch, leave, quotes, storage,
  hoursExports, features, isolation, hotDocument, largeLists, authChurn, functions and independence.
- `--project demo-xyz`: the emulator project. It must start with `demo-`, so the emulators can never reach a real project.
- `--no-strict`: always exit 0. By default, the run exits 1 on any new failure.

Scale knobs can be overridden with `STRESS_<KEY>`, e.g. `STRESS_COMPANIES=5`. See `lib/tiers.mjs`.
`STRESS_OP_TIMEOUT_MS` sets the per-operation timeout. The default is 30000.

## What it covers

- Stress scenarios:
  - clock-on/off and timesheet edits
  - bulk job create, reschedule and dispatch, with the job triggers
  - leave requests and approvals
  - quotes
  - photo and receipt uploads
  - hours-export mail with racing retry sweeps and injected Resend failures, checked for exactly-once sends
  - cross-tenant isolation and price-hiding attacks
  - hot-document contention
  - lists of 1,000+ jobs with pagination
  - auth churn and signup recovery
- Functional coverage: every export of `cloud/functions/index.js` is invoked in-process against the emulators.
  - callables use `.run(request)`
  - triggers use real snapshots
  - schedules are run directly
  - HTTP webhooks get locally signed stub payloads
- Independence check (`scenarios/independence.mjs`): runs every automatic app flow with no bot, box cron or box script.
  - It classes each flow as independent, degraded (the app says "needs doing by hand") or still bot/box-dependent.
  - It lists which queue collections have a Cloud Function consumer.
  - It scans the hosts the app and functions talk to.

Outside services are stubbed in-process by `lib/guard.mjs`:
- Resend, with Idempotency-Key replay and failure injection
- Stripe
- FCM
- Google OAuth/metadata

Any other outbound connection is blocked and recorded. Credential environment variables are removed before the run.

## Results

`REPORT.md` opens with the independence table. After that come:
- the per-tier summary: latency p50/p95/p99, unexpected denials, denials from the rules expression cap,
  aborted transactions, duplicate sends, integrity checks and the coverage table
- a list of new failures

Known, accepted findings are listed in `known-findings.json`. They are reported, but they don't fail the run.
