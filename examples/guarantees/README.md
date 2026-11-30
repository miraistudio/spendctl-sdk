# Guarantees you can run

The README of [`spendctl` on npm](https://www.npmjs.com/package/spendctl) has a table called "What is guaranteed": 22 rules the sidecar must never break, each with an end-to-end scenario. The sidecar is proprietary and its test suite is not public, so that table is a claim you cannot check by reading code.

This folder lets you check four of the rows yourself. One script starts the sidecar from the packages published on npm, sellers that answer `402` and change their price, and a mock facilitator, then prints what happened.

| Row | Rule | What the script does |
| --- | --- | --- |
| S08 | A seller that suddenly inflates its price (×10, as in [x402#3866](https://github.com/x402-foundation/x402/issues/3866)) needs a human before it is paid. | The seller asks $0.01, then $0.10. With `priceJumpFactor: 2` the second call is held for approval and nothing is settled for it. |
| S10 | A retried request with the same `Idempotency-Key` is not paid twice. | Five requests with one key are sent at the same moment: one is paid, four are refused as `duplicate_request` (the question in [x402#4198](https://github.com/x402-foundation/x402/issues/4198)). A later retry with that key is refused too; a new key pays. Three requests without a key are all paid: no key, no deduplication. |
| S14 | Concurrent requests can never overspend a budget, not even by one payment. | Twelve requests of $0.01 are sent at the same moment against a daily budget of $0.05. Five are paid, seven are refused. |
| S21 | A seller that raises its price a little at a time cannot take more than its `endpointBudget` from an agent; the agent's other endpoints keep working. | The seller asks $0.01, $0.014, $0.0196: each step is under the price-jump rule. With `endpointBudget` of $0.03 a day the third call is refused, and a call to another seller still goes through. |

## Run it

Node.js 22.13 or newer.

```sh
git clone https://github.com/miraistudio/spendctl-sdk
cd spendctl-sdk/examples/guarantees
npm ci
npm start
```

Expected output (the ports differ on every run):

```text
@spendctl/proxy 0.10.0, @spendctl/core 0.10.0, node v22.22.3

S08  A seller that suddenly inflates its price (x10, as in x402#3866) needs a human before it is paid.
     setup: priceJumpFactor 2; the seller asks $0.01 on the first call and $0.10 on the second
     observed: call 1 -> 200; call 2 -> 402 spendctl_approval_required (price_jump)
     observed: settled: $0.01
     PASS

S10  A retried request with the same Idempotency-Key is not paid twice.
     setup: roomy budget, $0.01 a call; five requests with one key at the same moment, a retry, a new key, then three without a key
     observed: five at once, one key -> 200 x1, 409 x4 (duplicate_request); settled 1
     observed: retry with that key -> 409; a new key -> 200; settled 2
     observed: three at once, no key -> 200, 200, 200; settled 5 (no key, no deduplication)
     PASS

S14  Concurrent requests can never overspend a budget, not even by one payment.
     setup: daily budget $0.05; twelve requests of $0.01 each, sent at the same moment
     observed: 200 x5, 402 x7; settled 5 payments; ledger $0.05
     PASS

S21  A seller that raises its price a little at a time cannot take more than its endpointBudget from an agent; the agent's other endpoints keep working.
     setup: priceJumpFactor 2, endpointBudget $0.03 a day for the seller; it asks $0.01, $0.014, $0.0196 (x1.4 each time)
     observed: calls 1-2 -> 200, 200; call 3 -> 402 spendctl_denied (endpoint_daily_exceeded)
     observed: "spendctl refused to pay $0.0196 to 127.0.0.1:51431/report: $0.0196 would exceed the daily budget of $0.03 for 127.0.0.1:51431 (agent researcher, $0.024 already spent there)."
     observed: another seller afterwards -> 200; settled: $0.01, $0.014, $0.01
     PASS

all 4 scenarios passed
```

The script exits with status 1 if any scenario fails.

## See the rule do the work

Each scenario's policy is a few lines of YAML in `run.mjs`. Take the rule out and run it again:

- In S08, replace `priceJumpFactor: 2` with `budget: { daily: "1.00" }`. The second call returns `200`: the sidecar pays the inflated price, which is the behaviour x402#3866 describes for a client with only a spend cap.
- In S21, delete the `endpointBudget` line. The third call is paid.

Both runs end in `FAIL`, because the script still expects the refusal.

## What S10 covers, exactly

The sidecar treats a request as a duplicate when the same agent already sent the same `Idempotency-Key` to the same host and path within `idempotencyWindow` (10 minutes by default) and that attempt is reserved, settled, unconfirmed or waiting for approval. The check and the reservation happen in one step under the ledger's lock, before anything is signed, which is why five simultaneous requests produce one signature. A duplicate is refused with `409`; the first answer is not replayed.

The key is the caller's. Requests without one are separate purchases to the sidecar, however alike they look, and only the budgets bound them.

## What this does and does not show

It shows how the published packages behave, on your machine, with every request going over HTTP between separate servers on `127.0.0.1` and every payment signed with EIP-712 and verified by the facilitator.

It does not show:

- **Anything on a chain.** The facilitator is a mock: it checks signatures and records settlements in memory. No funds move and no RPC is called. The key is generated for each scenario and thrown away.
- **The other 18 rows.** They run in the product's own CI, which you cannot see. More rows can be added here; open an issue if one matters to you.
- **The source.** You are running a published build, pinned to an exact version in `package.json` and `package-lock.json`. To test another release, change the three `@spendctl/*` versions and run `npm install`.
- **The CLI wiring.** The script constructs the sidecar through `@spendctl/proxy`, the package the `spendctl` CLI starts, rather than through the CLI itself.

If a scenario fails for you, or you can make the sidecar pay something a rule should have stopped, that is a security report: **security@spendctl.dev** (see [SECURITY.md](../../SECURITY.md)).

## Licence

The script in this folder is Apache-2.0, like the rest of this repository. `npm ci` installs `@spendctl/core`, `@spendctl/mock` and `@spendctl/proxy`, which are proprietary: each carries its licence in the package, and installing or running them means accepting it and the [terms of service](https://spendctl.dev/terms).
