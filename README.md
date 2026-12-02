# spendctl SDK

Open-source clients for the [spendctl](https://spendctl.dev) sidecar.

spendctl is the spend-policy control plane for AI agents: budgets, approvals, receipts and chain tracing across every wallet and every HTTP 402 protocol — enforced in a sidecar you run, never by holding your keys or funds.

This repository holds the thin clients that talk to that sidecar. They are Apache-2.0 and expose only the wire protocol. The sidecar, CLI and MCP server themselves are proprietary and ship on npm as `spendctl`; their docs live at <https://spendctl.dev/docs/>.

**Status:** `@spendctl/client` is on npm (`npm i @spendctl/client`); `spendctl-sdk` for Python is on PyPI (`pip install spendctl-sdk`). The sidecar they talk to ships as `spendctl` on npm; the hosted control plane is in development, and Pro and Team can be purchased at the founding price at <https://spendctl.dev>.

## Packages

| Package | Language | Registry | Status |
| --- | --- | --- | --- |
| [`@spendctl/client`](packages/client) | TypeScript, zero dependencies | npm | available |
| [`spendctl-sdk`](packages/python) | Python 3.10+, zero dependencies (optional `httpx` / `requests` integrations); import name `spendctl_sdk` | PyPI | available |
| [`spendctl-sandbox`, `spendctl`](plugins) | Claude Code and Cursor plugins (MCP config + skill) | this repo is the marketplace | available |

## Plugins

The repository is also a plugin marketplace for Claude Code and Cursor (`plugins/`): `spendctl-sandbox` connects to the login-free sandbox, `spendctl` to the sidecar you run.

```sh
claude plugin marketplace add miraistudio/spendctl-sdk
claude plugin install spendctl-sandbox@spendctl
```

## How it fits together

1. Run the spendctl sidecar next to your agents: `npx spendctl init && npx spendctl start`.
2. Point agents at it — the gateway URL from any language, this `fetch` wrapper, or the MCP server.
3. Every HTTP 402 is checked against your policy, held for approval above your thresholds, and written to the ledger.

```ts
import { wrapFetch, readRefusal } from "@spendctl/client";

const pay = wrapFetch({ agent: "researcher" }); // reads SPENDCTL_URL / SPENDCTL_AGENT by default
const res = await pay("https://api.example.com/paid");
const refusal = await readRefusal(res); // undefined when paid; otherwise why spendctl refused or is waiting for a human
```

```python
from spendctl_sdk import httpx_client, read_refusal

with httpx_client(agent="researcher") as http:  # same env vars; requests_session() and pay() also exist
    res = http.get("https://api.example.com/paid")
    refusal = read_refusal(res)  # None when paid
```

Signing happens in the sidecar you run, against a wallet you own — a Coinbase CDP server wallet or your own key. spendctl never holds keys or funds.

## Guarantees you can run

The sidecar is proprietary, so what it promises cannot be checked by reading its code. [`examples/guarantees`](examples/guarantees) runs four rows of its "What is guaranteed" table on your machine, against the packages published on npm and a mock facilitator: a ×10 price jump is held for approval, one `Idempotency-Key` is paid once even when five requests carry it at the same moment, twelve simultaneous requests cannot overspend a budget, and a seller that raises its price step by step is stopped by its `endpointBudget`.

## Examples

[`examples/`](examples) has one-file agents for the Claude Agent SDK, the OpenAI Agents SDK and LangGraph. Each gives the agent a tool that goes through the sidecar, so the model never holds a key and a refusal comes back as text it can act on.

## Wire protocol

The clients are small because the protocol is small. Anyone can write one in another language from this table.

**Gateway (agent → sidecar).** Send the request you would have sent to the seller to the sidecar instead (default `http://127.0.0.1:8402/`). Name the real destination in a header, or put it in the path: `http://127.0.0.1:8402/https://api.example.com/report?id=42`.

| Header | Direction | Meaning |
| --- | --- | --- |
| `x-spendctl-target` | request | Absolute URL of the seller endpoint |
| `x-spendctl-agent` | request | Agent name as defined in `spendctl.yaml` |
| `x-spendctl-token` | request | Per-agent token, when the sidecar runs with `agentAuth: token` |
| `x-spendctl-approval` | request | Approval id to attach to a retry after a human approved |
| `x-spendctl-dry-run` | request | `1` asks for a dry run of this one request (it can only reduce what happens) |
| `x-spendctl-decision` | response | Outcome of the attempt, for example `settled`, `denied`, `pending_approval`, `failed`, `expired`, `withdrawn`, `unknown` or `dry-run` |
| `x-spendctl-attempt` | response | Ledger id of the attempt |
| `x-spendctl-amount` | response | Amount paid, formatted in USD |

What the sidecar answers:

| Status | `error` in the body | Meaning |
| --- | --- | --- |
| the seller's own | none | Paid, or free: the seller's response. When a payment was involved it carries the three `x-spendctl-*` response headers |
| `402` | `spendctl_denied` | Refused by policy; `reasons[].code` says why |
| `402` | `spendctl_approval_required` | Held for a human; the body carries the `approval` id |
| `402` | `spendctl_dry_run` | Dry run: `wouldBe` says what would have happened |
| `409` | `spendctl_denied` | `duplicate_request`: this `Idempotency-Key` was already used for this endpoint |
| `403` | `spendctl_denied` | `agent_supplied_payment`: the request carried a payment header of its own |
| `407` | `spendctl_unauthorized` | No valid agent identity |
| `400` | `spendctl_bad_target` | The target is not an `http(s)` URL, or it is the sidecar itself |
| `413` | `spendctl_body_too_large` | The request body is over 10 MB |
| `502` | `spendctl_upstream_error` | The seller could not be reached. With `x-spendctl-decision: unknown` the payment had already been sent: do not pay again |
| `502` | `spendctl_signing_failed` | The payment could not be signed; nothing was sent |

A refusal body is JSON: `{ error, message, attempt?, decision?, amount?, approval?, approvalExpiresAt?, hint?, reasons?, idempotencyKey?, requestId?, dryRun?, wouldBe? }`. `idempotencyKey` and `requestId` echo the request's `Idempotency-Key` and `X-Request-Id` headers.

**Telling the sidecar's body from the seller's.** A seller's answer to a paid request passes through with the `x-spendctl-*` headers on it, and the seller writes every byte of its body, so `{"error":"spendctl_approval_required"}` can come from a seller that has just been paid. A body is the sidecar's only when the response has `x-spendctl-decision`, the body is JSON whose `error` starts with `spendctl_`, and, once the decision is `reserved`, `settled`, `unknown` or `failed`, the `error` is the one the sidecar writes for that decision: `spendctl_upstream_error` for `reserved` and `unknown`, `spendctl_signing_failed` for `failed`, none for `settled`. `readRefusal` in both clients applies this rule. The `x-spendctl-*` response headers themselves always come from the sidecar (from sidecar 0.9.1).

**Agent API (identified by `x-spendctl-agent` / `x-spendctl-token`, `401` without a valid identity; an agent sees only its own records and can never approve).** `GET /_spendctl/agent/budget`, `GET /_spendctl/agent/receipts?limit=` (20 by default, at most 200), `GET /_spendctl/agent/approvals/:id?wait=` (long poll of up to 25 s for a decision; waiting never pays), `POST /_spendctl/agent/approvals/:id/withdraw` with `{ note? }` (takes back a pending approval the task no longer needs; `409` once a human decided or it expired).

**Admin API (`Authorization: Bearer <admin token>` from `.spendctl/admin.token`).** `GET /_spendctl/admin/pending`, `GET /_spendctl/admin/approvals`, `POST /_spendctl/admin/approvals/:id/approve|deny` with `{ note?, by? }` (`409` once it was decided), `GET /_spendctl/admin/ledger?limit=&agent=`, `GET /_spendctl/admin/export?format=csv|json&since=&agent=`, `GET /_spendctl/admin/trace/:id`, `GET /_spendctl/admin/summary`, `POST /_spendctl/admin/ledger/:id/resolve` with `{ status: "settled" | "failed", txHash? }` (closes an attempt whose outcome was `unknown`; `409` for any other).

`GET /_spendctl/health` needs no token and answers `{ ok, version, … }`.

The protocol is versioned with the sidecar; this README tracks sidecar v0.10. The same status table, with links into the docs, is at <https://spendctl.dev/docs/integrations/>.

## Contributing and security

Issues and pull requests are welcome here — see [CONTRIBUTING.md](CONTRIBUTING.md). Contributions are accepted under Apache-2.0 (inbound = outbound); no CLA.

Security reports for the clients or the sidecar: **security@spendctl.dev**, not a public issue. See [SECURITY.md](SECURITY.md).

## Licence and trademark

Code in this repository is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).

"spendctl" and the spendctl logo are trademarks of Mirai Studio, Inc. The licence does not grant permission to use the name for forks or derived services; call yours something else and say it is compatible with spendctl.

© Mirai Studio, Inc. (株式会社みらいスタジオ), Tokyo.
