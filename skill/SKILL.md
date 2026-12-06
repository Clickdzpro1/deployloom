---
name: deployloom
description: Rehearse trusted local project builds and tests before Vercel, GitHub Actions, or generic cloud deployment; diagnose environment contracts, import casing and build failures.
---

Use `deployloom inspect . --provider auto` for local static checks and a parity ledger. If unavailable, install from the user's Deployloom checkout with `npm install --global /path/to/deployloom`; do not assume registry publication.

For a trusted project the user wants to build, run `deployloom rehearse . --provider vercel --timeout 120`. It executes real package scripts or deployloom.json command arrays, using installed local dependencies and simulated CI flags. Commands can access the network, spend money and change files. No dependency install or deployment is performed by Deployloom itself.

Read the generated JSON. Explain blocking findings, evidence and actionable fixes. Distinguish checked, simulated, failed and unverified areas. Do not call a passing result production-ready: remote permissions, quotas, cloud services, runner OS and clean dependency installs remain unverified.

For custom runtimes or monorepos, choose a project root and provide deployloom.json steps as explicit command arrays, requiredEnv names and an optional outputDir. A custom step can call a local container build. Deployloom does not silently load .env files or pull cloud secrets.

For closer Vercel parity, the user can separately authorize the official Vercel CLI workflow. Never deploy, pull secrets, alter cloud settings, or change billing just because the local rehearsal succeeded.
