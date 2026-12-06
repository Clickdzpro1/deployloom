# Deployloom — local build testing before cloud deployment

**Rehearse the build. Catch the failure early.**

An open-source tool by **[Clickdz.ai](https://clickdz.ai)** for developers deploying to **Vercel, GitHub Actions, and other clouds**. Run local checks, rehearse real builds and tests, and get actionable errors before spending another cloud build cycle.

The distinctive output is a **cloud parity ledger**: exactly what was checked, what was simulated, and what still needs a real provider preview. No account, no runtime dependencies, MIT licensed.

> Experimental v0.1. This is a local build assistant, not a perfect replica of any cloud. It cannot guarantee production success or quantify cost savings. Existing tools already support local builds; Deployloom combines checks, evidence and explicit parity gaps in one small workflow.

## Quick start

Node.js 20+ required. Not yet published to npm.

```sh
git clone https://github.com/Clickdzpro1/deployloom.git
cd deployloom
npm install --global .

# Configuration checks only; writes reports but does not run project scripts
deployloom inspect /path/to/your-app --provider vercel

# Execute trusted project build/test scripts using installed local dependencies
deployloom rehearse /path/to/your-app --provider vercel --output app-rehearsal
```

Open `app-rehearsal.html`. Use `app-rehearsal.json` in agents or CI. Inspect mode also writes HTML and JSON (default `deployloom-report`). Existing reports require `--force` to replace.

You can also run directly from this checkout with `node bin/deployloom.mjs inspect /path/to/app`.

## What it catches

| Check | Example finding | Next action |
| --- | --- | --- |
| Configuration | Malformed package.json or vercel.json | Fix the exact configuration file |
| Reproducibility | Conflicting or missing lockfiles | Choose the deployment package manager |
| Environment contract | DATABASE_URL is absent locally | Supply it locally and in the cloud environment |
| Import case | ./Widget differs from ./widget on disk | Correct the path before a Linux build |
| Build/test command | Nonzero exit, missing module, type error | Read the captured log and suggested fix |
| Build budget | Command exceeds timeout | Resolve the stall or set an intentional budget |
| Output contract | Missing or empty dist directory | Align the output setting with actual artifacts |

No dependency installation is performed automatically. Install your project's dependencies first. Default rehearsals run the package's `build` and `test` scripts when present. Missing scripts are visible findings. A failed step stops the remaining steps.

## Provider profiles

- **Vercel:** validates vercel.json, surfaces build-command overrides, and supplies local preview CI flags.
- **GitHub Actions:** supplies CI/GITHUB_ACTIONS flags and records that a hosted workflow was not actually executed.
- **Generic cloud:** supplies CI=true and runs your own command contract, including other runtimes or local container builds.

These flags are approximations. They do not provision runner images, emulate serverless routing, install services, pull secrets, copy dashboard settings, or reproduce provider quotas.

For closer Vercel build parity, separately use the official [vercel pull](https://vercel.com/docs/cli/pull) and [vercel build](https://vercel.com/docs/cli/build) workflow. That can fetch private settings and credentials, so Deployloom does not run it automatically. For actual GitHub workflow behavior, see [GitHub Actions variables](https://docs.github.com/en/actions/reference/workflows-and-actions/variables).

## A portable build contract

Create `deployloom.json` in the app you are testing:

```json
{
  "provider": "vercel",
  "requiredEnv": ["DATABASE_URL"],
  "outputDir": "dist",
  "steps": [
    {"name": "build", "command": ["npm", "run", "build"], "timeoutSeconds": 120},
    {"name": "test", "command": ["npm", "test"], "timeoutSeconds": 60}
  ]
}
```

On Windows, custom .cmd launchers need an explicit command such as `["cmd", "/c", "npm", "run", "build"]`. The built-in default npm runner handles this automatically. Other runtimes work through command arrays: Python, Go, Rust, Docker, or any installed build tool. Deployloom itself remains a Node CLI.

All names in `.env.example` are treated as required too. This is a deliberate simple contract; keep optional variables out or use only `requiredEnv` in deployloom.json. It checks the shell environment and profile flags. It never loads .env files or prints their values. Your framework may load them itself during the actual build.

A vercel.json `buildCommand` must be mirrored explicitly in your custom steps; the tool blocks instead of silently running the wrong build.

`outputDir` must be inside the project. Presence is checked after a successful rehearsal, but existing artifacts are not deleted: artifact freshness and content correctness remain your responsibility.

## Use with any agent or CI

```sh
deployloom install-skill --directory .agents/skills
deployloom install-skill --directory .claude/skills
deployloom rehearse . --provider github --strict
```

The skill is plain Markdown; the JSON report is provider-neutral.

Exit codes: **0** = no blocking findings, **1** = errors (or warnings with `--strict`), **2** = invalid invocation, configuration access, or output-write failure. An inspect pass means only static checks passed. Custom steps define what is tested; their names alone do not prove coverage.

## Why local first?

Cloud build failures are useful feedback, but waiting for them repeatedly is avoidable for many configuration and compilation issues. Run the same declared commands locally, understand the evidence, fix the issue, then use a real cloud preview for the remaining gaps. Pair it with [Runvelope](https://github.com/Clickdzpro1/runvelope) to measure how much CPU and RAM the app uses.

## Limits and privacy

Project scripts are real programs. They may change files, access credentials, call paid APIs or deploy if your scripts do so. This is not a sandbox or an installer. Run trusted projects only.

The default runner uses the current OS and installed dependencies. It does not perform clean installs, solve Node semver ranges, execute a GitHub workflow YAML, or guarantee cross-platform parity. Import checks use a bounded heuristic scan (1,500 files; source files under 512 KB), skip symlinks, and only flag resolvable case mismatches. Generated imports, aliases, dynamic paths and complete module resolution remain unverified.

Logs retain the last 1 MB per step and redact known sensitive environment values and common token forms on a best-effort basis. **Review reports before sharing.** Unrecognized secrets or values transformed by a script may remain. Reports include project folder name and local OS/Node version. No telemetry or cloud requests are made by the tool itself.

Timeout cleanup targets the launched process group on Unix and process tree on Windows; detached or escaped processes may require manual cleanup. A passing build does not prove runtime behavior, security, latency or bill correctness.

## Development

```sh
npm test
npm run check
```

Tests exercise real subprocess success/failure, timeouts, redaction, output contracts, Linux import casing and overwrite guards. CI runs on Windows, macOS and Linux.

## Support the project

[Star Deployloom on GitHub](https://github.com/Clickdzpro1/deployloom) if local deployment rehearsals help your workflow. Bug reports with a small reproducible project are especially useful.

By **[Clickdz.ai](https://clickdz.ai)**. Created by **Fateh Sayad**, founder of [MAX](https://maxforce.dev).
