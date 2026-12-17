# Give Upstream

**Fund the open-source packages your applications depend on.** Give Upstream is a GenLayer prototype for community-funded rounds: sponsors define eligible npm packages and applications, maintainers submit code evidence, and validators assess whether a package is used in a real feature.

> [!CAUTION]
> **Prototype only — simulated funds, not production finance.** Use test GEN on StudioNet. AI-assisted evidence review can be inconsistent, and payment recovery is not guaranteed.

## Contents

- [How it works](#how-it-works)
- [Features](#features)
- [Run locally](#run-locally)
- [Deploy to Vercel](#deploy-to-vercel)
- [Network and contract](#network-and-contract)
- [Rules and evidence](#rules-and-evidence)
- [Payouts and limitations](#payouts-and-limitations)
- [Verify the project](#verify-the-project)

## How it works

1. **A sponsor opens a round.** They fund a pool, select npm packages and applications, pin each application to a Git commit, and set the submission and review windows.
2. **A maintainer registers a package.** Registration checks the npm package's repository metadata and a wallet marker in that repository.
3. **The maintainer submits evidence.** They identify a source file and line at an application's pinned commit. Anyone can also preview evidence without creating a claim or payout entitlement.
4. **The community reviews claims.** During the review window, another wallet may challenge an integrated claim with additional evidence. The maintainer can respond during the following window.
5. **Anyone can finalize the round.** Each eligible package earns one point per qualifying application. The pool is allocated by points; the sponsor receives any rounding remainder or the full pool if no claims qualify.

## Features

- Independent, on-chain funding rounds with separate timelines and pinned application commits.
- Maintainer registration, evidence previews, claims, challenges, responses, and revision history.
- Validator-reviewed evidence for dependency declaration, imports, functional use, production context, example-only use, and consistency.
- Wallet and relayer payouts, transaction tracking, finalized-state checks, and round export.
- Responsive dashboard with **Overview**, **Claims & AI**, **Payouts**, **My rounds**, and transaction lookup.

## Run locally

### Requirements

- Node.js and npm.
- Python 3.12 for the included local static-file server.
- An EVM wallet on GenLayer StudioNet only if you want to submit transactions. Browsing finalized data does not require a wallet.

### Start the dashboard

```bash
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:4173/>. The build bundles the frontend into `dist/`; the start script serves that static output. Rebuild after changing files in `web/`.

The landing-page island animates with WebGL2 when available and falls back to a lightweight CSS float over a static WebP image on browsers without WebGL2. The pause/play control works in either mode, and reduced-motion preferences are respected. Review Remotion's license requirements before commercial distribution.

## Deploy to Vercel

This project builds to a static site and does not require a custom backend or server functions. The root [`vercel.json`](vercel.json) runs the production bundle and publishes `dist/`. In Vercel project settings, set **Root Directory** to `.` (repository root), not `web/`; the package manifest and build configuration live at the repository root.

| Vercel setting | Value |
| --- | --- |
| Framework preset | Other |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output directory | `dist` |

The app uses hash-based routes, so pages such as round details work when loaded directly. Local development uses Python only to serve `dist/`; Python is not part of the Vercel build.

## Network and contract

The frontend is pinned in [`web/network.js`](web/network.js) to **GenLayer StudioNet (chain ID `61999`)** and the active contract:

`0x54311736fc9f08503f6c890dcFf858F048f08924`

The contract's normalized source hash is `f4d8e37e3dc00d00fa24ec4e026ecc91f52c5965b842431078896dd10cc1b85d`. An earlier deployment at `0x3DA7562cE511365494e24b0f35bB8110fD41f37A` is archived and read-only in the dashboard. Existing rounds and pending payments remain on the deployment where they were created.

The app discovers injected EVM wallets using EIP-6963 and a browser-provider fallback. It does not provide WalletConnect QR sessions. Transactions may incur StudioNet network fees; no real funds should be used.

## Rules and evidence

- A round supports **1–8 unscoped npm packages** and **1–20 applications**. Each package maps to a distinct GitHub repository; each application is pinned to a distinct, full lowercase commit hash.
- Submission windows are 1–2,160 hours. Review and response windows are each 1–720 hours. A short 120/35/35-second test mode is restricted to StudioNet and pools of at most 1,000,000 attoGEN.
- During the submission window, `register(package)` checks the npm latest metadata and `.give-upstream` on the package repository's default branch. The marker format is `give-upstream <package> <lowercase-0x-wallet>`.
- Only the registered wallet can submit one claim per package/application pair. The cited source and manifest are fetched from the pinned commit. Selected applications can also require a `package-lock.json` check.
- Validators assess the evidence and compare structured results. A positive result requires consistent evidence of a declared dependency, import, functional use, and production context; example-only use earns no point. Validator agreement on one transaction does not guarantee the same result on a later review.
- A challenge can remove a point only when the follow-up establishes example-only use. A maintainer may respond to a successful challenge with distinct evidence. Inconclusive follow-ups preserve the last supported decision.
- Evidence is fetched from mutable external sources during execution. The contract records digests and excerpts, not full source-file archives. Registration demonstrates access to a repository; it does not prove package ownership or independent adoption.

## Payouts and limitations

Withdrawals can be requested by a recipient or an authorized relayer. The frontend verifies transaction inputs, finalized execution, state changes, and—when available—recipient and amount. These checks improve transaction tracking; they do not guarantee that a transfer can be recovered.

- **Wallet recipients:** check the wallet credit before acknowledging a transfer. Acknowledgement is the recipient's statement, not automatic proof. Failed external transfers have no guaranteed automatic retry or refund.
- **Intelligent-contract recipients:** an opted-in StudioNet receiver can implement `receive_upstream(payment_id)`. A pending contract payment can be reconciled against its child transaction. A confirmed failure restores the allocation only if the contract has enough balance to cover all accounted funds. Missing or conflicting receipt data, or insufficient balance, can leave a payment pending indefinitely.
- **Consensus and RPC:** validators rely on the same Studio RPC for receipt data. StudioNet simulates balances; observed recovery in a test does not establish behavior on another network or with real assets.

See GenLayer's [value transfer guide](https://docs.genlayer.com/developers/intelligent-contracts/features/value-transfers) for the underlying transfer behavior. The sample receiver is in [`tests/receiver.py`](tests/receiver.py).

## Verify the project

Install the Python test dependencies first:

```bash
python -m pip install -r requirements.txt
```

Run the local checks:

```bash
genvm-lint check contracts/give_upstream.py
python -m pytest -q tests
node --check web/app.js
npm test
npm run build
```

Optional StudioNet receipt verification is read-only and requires access to the network and retained transaction history:

```bash
node tests/recovery.js --verify
node tests/studionet.js --verify
```

The corresponding `--deploy-test` modes submit transactions and deploy test contracts on StudioNet. Run them only when you intentionally want to create public test activity.
