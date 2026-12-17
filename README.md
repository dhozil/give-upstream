# Give Upstream

Give back to the projects your software depends on.

Sponsors create independent rounds in one GenLayer contract for JavaScript and TypeScript maintainers. Each eligible application with supported evidence of feature use earns its library one point. Reviewers can challenge awards and maintainers can respond before anyone finalizes the allocation. **Prototype for simulated funds only.**

## Run the dashboard

Use Node.js, npm and Python 3.12 in this folder. Only the compiled static site in `dist/` is served.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open [Give Upstream](http://127.0.0.1:4173/). The client reads finalized StudioNet state directly. It pins the network, contract address and normalized source hash in `web/network.js`. URL parameters cannot change the deployment. Rebuild after editing the source. The landing animation uses Three.js and Remotion Player, respects reduced motion and has a static WebP fallback. Check Remotion license requirements for your organization before commercial distribution.

- **Connect wallet** discovers injected EVM wallets with EIP-6963 and falls back to the browser provider. Use a wallet extension or wallet browser and approve StudioNet chain 61999. The app does not use WalletConnect QR sessions. No wallet is needed to browse. The SDK can route wallet transactions through the GenLayer consensus contract and include network fees.
- **Start a round** accepts a name, test GEN amount, two window lengths, npm repositories and pinned application commits. The wallet funding the round becomes its sponsor. New rounds can coexist with older ones. Follow the submitted hash in the transaction list and use its returned round ID to open the result.
- **Explore rounds** shows the newest ten rounds with earlier pages available. The **My rounds** tab searches all pages for the connected wallet. Open a round to inspect terms, register, submit, preview, review or withdraw as permitted by its phase and your address. Refresh when a window changes. **Export JSON** saves the current round snapshot. The round has separate **Overview**, **Claims & AI** and **Payouts** tabs. Select a claim to inspect earlier revisions.
- [Round 1 payouts](http://127.0.0.1:4173/#round/1/payouts) shows the verified recovery. [AI consensus](http://127.0.0.1:4173/#consensus) opens a finalized preview from the archived deployment. Preview points do not contribute to payouts.
- Look up a finalized preview, submission, challenge or response by transaction hash, or open a confirmed review from **Activity** in the submitting browser. The report shows the five AI checks, manifest check, citation, source digests and receipt votes. Idle entries remain separate from agreement. Node configuration identifies the configured model only. A revision read directly from the contract has no transaction hash, so use the hash lookup to retrieve individual votes. The review result can differ from the current claim after a challenge or response.

## Contract rules

1. A sponsor funds `open_round(libraries, apps, open_hours, review_hours, lock_apps, title)` and receives an integer ID. The frontend appends the ID to every round-specific method. Direct callers omitting it target round 1. Use `list_rounds(before)` for pagination. Map 1–8 unscoped npm names to distinct lowercase GitHub repositories and 1–20 eligible apps to distinct full lowercase commit hashes. The sponsor selects projects and must check provenance, common control and forks. Submission lasts 1–2,160 hours. Challenge and response windows each last 1–720 hours. Only StudioNet pools up to 1,000,000 attoGEN can use two zero durations for a 120/35/35 second test.
2. During submission, `register(package)` checks npm latest metadata against the approved repository and reads `.give-upstream` on its main branch. Its content must be `give-upstream <package> <lowercase-0x-wallet>` for the caller. Registration records the version, repository field, URLs and SHA-256 digests. These are snapshots of mutable sources. The npm repository field is publisher supplied. A marker demonstrates repository access and does not prove legal ownership.
3. Only the registered wallet may `submit(package, app, path, line)` once per pair. The contract fetches the pinned root package.json and source. Use UTF-8 files up to 16,000 bytes each and a one-based line with up to 240 trimmed characters. Apps selected in `lock_apps` also require a package-lock.json with a packages map, matching root specifier and canonical npm tarball URL, up to 500,000 bytes. This check does not verify tarball integrity or resolve semver. A matching source hash cannot earn another point for the same library. Anyone can run `preview_claim` while open without creating a claim or assigning funds.
4. The validator callback independently fetches evidence and compares the complete structured result including the quote, URLs, digests, six checks, verdict and points. A declared dependency, real import, functional call, production context and consistent evidence are required for a point. Example-only code earns zero. Uncertain or contradictory evidence yields `insufficient`. Consensus on one transaction does not guarantee identical judgments on another.
5. During review a different wallet may `challenge` an integrated claim with a new path at the same commit. Only an example verdict removes the point. During responses only the registered maintainer may `respond` to that reversal with a distinct path. The contract rechecks the original evidence and challenge fingerprint. Inconclusive follow-ups preserve the last supported decision. Unavailable files cause the call to fail and allow retry within the window. An initially insufficient claim has no appeal. `get_revision(package, app, revision, round_id)` exposes each recorded actor, time and review result. File digests and excerpts are retained rather than full file archives.
6. After both windows expire anyone may call `finalize()` once. Each library receives `pool * points // total_points` in attoGEN. The sponsor receives rounding remainders or the entire pool if no claims qualify. Amounts aggregate by wallet. There are no platform fees.

## Payment and confirmation limits

A settled allocation can be withdrawn by its recipient or sent to that same address by an authorized relayer. Use `set_relayer(operator, round_id)` or pass an empty operator to revoke it. Each withdrawal clears the amount due and opens a pending attempt identified by `round:recipient:attempt`. An accepted transaction, a finalized withdrawal, a temporary balance change or elapsed time alone cannot prove delivery.

- **Wallet recipients** use the default external transfer. Check the actual wallet credit before calling `acknowledge(attempt, round_id)`. Only the recipient can make this statement. It records `acknowledged`. There is no automatic proof, refund or retry for a failed wallet transfer. Without acknowledgement the attempt stays pending.
- **Intelligent Contract recipients on StudioNet** must implement a payable `receive_upstream(payment_id)` method and opt in from the recipient address with `set_relayer(operator, round_id, True)` before withdrawing. This flag applies to future attempts. Only use it for compatible contracts. The wallet UI uses the default route. See `tests/receiver.py` for the test receiver.
- **Verify receipt** in Payouts lets any signer call `reconcile(beneficiary, child_hash, round_id)` for a pending contract payment. Use the child hash from the withdrawal's triggered transactions. The validator callback independently queries the same Studio RPC and compares the complete proof. It checks finality, internal message origin, triggering parent presence, sender, recipient, value and exact method with the payment ID. The execution records in `leader_receipt` must agree on the outcome and calldata. Each accepted proof remains available through `get_payment_receipt(payment_id)`.
- **SUCCESS** marks the contract attempt delivered. **ERROR** restores the claim once, only if the sender balance covers all accounted rounds plus this amount. The recipient or its authorized relayer can then retry with a fresh ID. Conflicting or unavailable receipts and missing funds leave the attempt pending. Reconciliation can be retried when the data or funds become available.

[GenLayer's value transfer guide](https://docs.genlayer.com/developers/intelligent-contracts/features/value-transfers) warns that a failed child call has no guaranteed automatic refund. Studio simulates balances. All validators depend on the same RPC for receipt data. The balance check protects accounted reserves but cannot establish the origin of surplus funds. Recovery can remain blocked indefinitely. The test below covers one observed StudioNet return. It provides no guarantee for external EVM transfers or other networks.

The dashboard checks the transaction hash, sender, contract, method, arguments, finalized execution and state readback. It checks the emitted recipient and exact amount for withdrawals. Each round reconciles unallocated and claimable amounts plus pending, acknowledged and delivered transfers against its pool. Contract details compare the global balance and reserve. RPC failures leave confirmation unresolved.

## Verification

```powershell
python -m pip install -r requirements.txt
genvm-lint check contracts/give_upstream.py
python -m pytest -q tests
node --check web/app.js
npm.cmd test
node tests/recovery.js --verify
node tests/studionet.js --verify
```

Both verification commands read StudioNet receipts and finalized state without signing or publishing. They require an available RPC and retained history. The JavaScript timeout test deliberately prints a simulated RPC error. The Windows adapter in `tests/local_vm.py` targets the pinned runner and gltest version.

### StudioNet recovery on 15 December 2026

The dashboard pins `0x54311736fc9f08503f6c890dcFf858F048f08924` with normalized contract SHA-256 `f4d8e37e3dc00d00fa24ec4e026ecc91f52c5965b842431078896dd10cc1b85d`. This is a fresh deployment. Earlier rounds and pending payments remain on their original contracts.

In round 1, receiver `0x325619218778031a77bB2262C39163DdF6DebEA8` declined a 14,761 attoGEN sponsor refund. The runner observed 14,761 back at Give Upstream and zero at the receiver. Reconciliation restored the full claim. After the receiver enabled acceptance, the retry delivered 14,761 exactly once. Give Upstream ended with zero balance and zero accounted funds. A further withdrawal failed with `No amount due`.

| Operation | Transaction hash |
| --- | --- |
| Deploy Give Upstream | `0x2c603a9ceff373f2f698fd9a8ba06a74ff2aca1c6ed20935d313d514fabff737` |
| Rejected child | `0xef2709503478d77c4104baef5d355fbdb6e8bf640a63a82c11b248a7437e256e` |
| Restore claim | `0xa0a53b07e85739adc022938d93f44ac514afaf3e330aa7a8ae0ab958bce781b9` |
| Successful child | `0x8756a3cf7b25ec04f8b4d36521508c5b3fae5ffafb57c15a48876ec7202961a9` |
| Confirm delivery | `0x5ac3d2a4059d039fbe93524d33b52ea4d5a79582bd792fb4aa5978fe5a1b2c92` |
| Duplicate rejected | `0xa55e3e88c2dae7fe8dbdebb792f658207585a810eb8048e8563f4c1fe9fdd776` |

`node tests/recovery.js --verify` checks seven finalized transactions including both withdrawal parents, compares both stored proofs and reads the receiver's delivery count and balance. Intermediate balance snapshots were checked during the live test only. For an intentional new public deployment, `node tests/recovery.js --deploy-test` publishes both contracts and runs the scenario with temporary accounts and simulated funds.

### Archived StudioNet run on 15 December 2026

The previous deployment was `0x3DA7562cE511365494e24b0f35bB8110fD41f37A`. The normalized contract SHA-256 is `c29b691c46c612e2d7af6668908048830614cc6ac33d2584af11c0933eb90864`. The read-only verifier checks 16 finalized transactions across two rounds using simulated balances. Fifteen executed successfully. The final duplicate withdrawal reverted as expected.

#### Round 1 — sponsor refund

Two temporary accounts participated. All seven transactions finalized with `FINISHED_WITH_RETURN`.

| Operation | Transaction hash |
| --- | --- |
| Deploy | `0xfcf6f76e208fcd8f0a08d2443ad4375fd5f3ce667b470123c215c151158b8583` |
| Open round | `0x06e99eeeabcd4aa6df31f78c39cdda17f3e68562bec30bc875f3656b62fd4bc4` |
| Authorize relayer | `0x700322834002a7e41633fbf654f0b19a6512b2a1f4bcf24c73edf415faeb8700` |
| Preview evidence | `0x2002ca02a18f79d4851f80ce3f08feb11621e8b7dbe43f7748196041781807f7` |
| Finalize | `0xe217ebad1b5e5f0dd2d12e2e89b7900dbe8c606640df9c3c5747a725a70ed9c7` |
| Withdraw for sponsor | `0xaf13a9c34945247a5baabc4f5dc7e0707c9b00a074319474ab4ebc507b02babf` |
| Acknowledge attempt 1 | `0x175904aef7163b1be6cb28f6da8538ccc77faee3c3f9c027afcf9c661b82dd4d` |

There were zero registered payees and zero reward claims. The relayer paid transaction fees for the withdrawal. Between the pre-withdrawal and pre-acknowledgement reads, the sponsor balance rose from 99,764,115,999,995,538 to 99,764,116,000,007,883 attoGEN. The contract balance fell from 12,345 to zero. The live run checked those snapshots. Read-only verification checks the emitted amount, recipient and current state. It cannot reconstruct the historical wallet snapshots.

The archived preview of `is-unicode-supported` at line 9 of `sindresorhus/log-symbols`, commit `aab590f8cb4b895b39f3d6d97d458daa6a8fc9ae`, returned `integrated` with one preview point. Earlier contracts produced different production-context judgments for these same files. This version gives the model the complete pinned manifest and explicit criteria for shipped runtime exports. The latest test passed its strict expectation. One positive result does not establish consistency across independent runs.

#### Round 2 — maintainer payout

Archived round 2 used separate sponsor, maintainer and reviewer wallets controlled by one test runner. The npm package `polymer-dhozil` and [pinned consumer](https://github.com/dhozil/give-upstream-e2e/tree/1138de5c1ff376e4c80db00c63dc41afec1436d5) share a GitHub owner. This controlled integration test does not demonstrate independent adoption. The temporary wallet marker was removed after registration.

Both the submission and [challenge](http://127.0.0.1:4173/#consensus/0x847e9966f503ff9ea5ea62f21bbd7ad191932a4958a3aae628ffd730e2dc20a8) returned `integrated`. The library kept its single point. No reversal occurred, so the maintainer could not respond in this round. The reviewer relayed the payout. Before acknowledgement the maintainer balance rose from 298,786,400,009,529 to 298,786,400,047,700 attoGEN, an increase of 38,171. The contract balance and accounting reserve both fell to zero. These historical balance snapshots come from the live run.

| Operation | Transaction hash |
| --- | --- |
| Open round | `0x0d5501f40bb32174fcce1775dd84d501e9b73bc4b07462510f0ad9b84849bdc0` |
| Register | `0x26fdfbb0b7631f3a412b59a6d036096e32b9fc647282cca7ec18adee312b754c` |
| Submit | `0xe0dd51b48228d5a652bd69c735491276fcff0ab2d1e4c94026bb2c97bc63add1` |
| Challenge | `0x847e9966f503ff9ea5ea62f21bbd7ad191932a4958a3aae628ffd730e2dc20a8` |
| Finalize | `0xbdae25304c97b0e1d6d28dfed5e0fc3b72aba548256beb07d871e23aacaa6c15` |
| Authorize relayer | `0xe8861e147ad353d3c2c49af10b3e63d6c80ec1e550b64ae18e1de39032c58a83` |
| Withdraw for maintainer | `0x06b5742cce479484a3742a55f8596e55143da5b370067e12f818d5a8bba3e7ea` |
| Acknowledge attempt 1 | `0xa048052817e5590b338d4bc75afb75bd55f1461df6b9e02a492434b95b253f37` |
| Duplicate withdrawal rejected with `No amount due` | `0xddf8b61ae0626782fdc7868eb64d0663b877788d92c0489508edbef1d3f85b28` |

#### Separate tests and limits

The following StudioNet tests used modified contracts outside the dashboard deployment and the read-only verifier.

- A test initialized with a reversed claim rejected an unrelated wallet and accepted the registered maintainer’s response at revision 3. A complete reversal and response in one unmodified round remains untested.
- A test replaced the normal transfer with a call to a rejecting receiver. Child transaction `0x8e76d14986315d0b9bfa585b9151512d73eb08b97b47c8102f5a7f885bab22c4` finalized with an error. The receiver balance returned to zero and the sending contract held 14,761 attoGEN again. Its reserve still showed zero, the payment remained `pending` and no retry was verified. The test runner stopped on a temporary receiver balance. Subsequent finalized reads revealed the return. The new contract uses the receipt verification flow described above.

Direct Mode tests under `tests/` simulate simultaneous rounds, shared beneficiaries, refunds and recovery. A prior self-paid trial on a superseded contract showed an unexplained 823 attoGEN difference when accounting for execution fees alone. The relayed withdrawal avoids mixing recipient credits with signer fees.

For an intentional new public test only, `node tests/studionet.js --deploy-test` publishes code and transactions using fresh in-memory accounts. It keeps the strict integrated expectation and attempts refund reconciliation even if that expectation fails. Temporary keys are discarded when the process exits.
