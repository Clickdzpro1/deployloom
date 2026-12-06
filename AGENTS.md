# Deployloom agent guide

Deployloom performs local configuration checks and rehearses trusted build/test commands before a cloud deployment. It writes an actionable report and a cloud parity ledger. Brand attribution: Clickdz.ai.

## Setup

Requires Node.js 20 or newer. No runtime dependencies.

```sh
npm install --global .
deployloom --help
```

It is not yet published to npm. Run directly from this checkout with `node bin/deployloom.mjs` when preferable.

## Inspect before building

```sh
deployloom inspect /path/to/app --provider vercel --output inspect-app
```

Providers are `auto`, `vercel`, `github`, and `generic`. Inspect writes JSON/HTML reports without executing project scripts. It checks configuration, lockfiles, the declared environment contract, and resolvable import-case mismatches.

Read `issues` and the `parity` ledger. Each issue includes a stable `code`, `severity`, a message and a suggested fix. Distinguish checked, simulated, failed and unverified areas in your answer.

## Rehearse trusted commands

```sh
deployloom rehearse /path/to/app --provider vercel --timeout 120 --output app-rehearsal
```

This executes real build/test scripts with currently installed dependencies. Scripts can alter files, access credentials, invoke paid APIs or deploy if they contain those actions. Use a workload consistent with the user's task; this is not isolation.

Default steps run package build and test scripts when available. For another runtime or monorepo root, define `deployloom.json` with `steps` (explicit command arrays), `requiredEnv` (names only), and optional `outputDir`. All names in `.env.example` are also treated as required. The tool does not load .env files, install dependencies, or pull cloud secrets.

A failed step stops later steps. Read step logs, status, exit code and diagnostics. Known secret values are redacted on a best-effort basis: review logs before sharing. Reusing an output path requires `--force`.

## What a passing report means

Only the listed local checks and commands were exercised. CI environment flags are simulated; hosted runners, dashboard configuration, cloud services, permission rules, quotas, billing, artifact freshness and runtime correctness remain unverified.

Do not describe a pass as a production guarantee or promise specific cost savings. Use a real provider preview to validate the parity gaps. Official Vercel pull/build workflows require their own cloud access; local success does not authorize deployment or fetching secrets.

Exit codes: 0 means no blocking findings, 1 means errors (or warnings under `--strict`), and 2 means invocation/access/output failure. An inspect pass means static checks only.

## Skill and project validation

```sh
deployloom install-skill --directory .agents/skills
npm test
npm run check
```

CLI: `bin/deployloom.mjs`. Engine: `src/core.mjs`. Portable skill: `skill/SKILL.md`. Keep the parity ledger honest, environment values out of reports, and tests focused on observable build behavior. Preserve unrelated user edits.
