// Runs four rows of spendctl's "What is guaranteed" table on this machine.
//
// Everything is local: the sidecar from the packages published on npm, sellers that answer 402
// and change their price, and a mock facilitator that checks every EIP-712 signature the sidecar
// makes. The requests are real HTTP between real sockets on 127.0.0.1. The chain is the only
// thing that is not there: no funds, no RPC, a throwaway key generated for each scenario.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Ledger, parseConfigText } from "@spendctl/core";
import { MockFacilitator, MockSeller, serveFetch } from "@spendctl/mock";
import { listen, Sidecar } from "@spendctl/proxy";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const AGENT = "researcher";
const usd = (atomic) => `$${(Number(atomic) / 1e6).toFixed(6).replace(/0{1,4}$/, "")}`;

/** One policy for the agent `researcher`; `{name}` in it becomes that seller's host:port. */
const policy = (agentYaml, approvals = "") => `
version: 1
approvals:
  timeout: 5s
${approvals}
agents:
  ${AGENT}:
${agentYaml
  .trim()
  .split("\n")
  .map((line) => `    ${line}`)
  .join("\n")}
`;

/** Starts the facilitator, the sellers and a sidecar under `policyText`, and hands back what a test can observe. */
async function world({ policyText, sellers }) {
  const facilitator = new MockFacilitator();
  const servers = [];
  const urls = {};
  let yaml = policyText;
  for (const [name, routes] of Object.entries(sellers)) {
    const server = await serveFetch(new MockSeller({ name, facilitator, routes }).handler, { port: 0 });
    servers.push(server);
    urls[name] = server.url;
    yaml = yaml.replaceAll(`{${name}}`, new URL(server.url).host);
  }
  const config = parseConfigText(yaml);
  config.server.port = 0;
  const ledger = await Ledger.open(":memory:");
  const sidecar = new Sidecar({
    config,
    ledger,
    evmSigner: privateKeyToAccount(generatePrivateKey()),
    adminToken: "local-run-only-0123456789abcdef",
  });
  const running = await listen(sidecar, { port: 0, host: "127.0.0.1" });
  servers.push(running);
  return {
    urls,
    /** What the facilitator settled: the only place money "moves" in this run. */
    settlements: facilitator.settlements,
    /** What the sidecar's own ledger counts against the agent's budgets, in micro-dollars. */
    spent: () => ledger.spentSince(AGENT, 0),
    /** A request from the agent, sent through the sidecar. */
    call: (url, headers = {}) => fetch(`${running.url}/${url}`, { headers: { "x-spendctl-agent": AGENT, ...headers } }),
    async close() {
      await Promise.all(servers.map((server) => server.close()));
      ledger.close();
    },
  };
}

const scenarios = [
  {
    id: "S08",
    rule: "A seller that suddenly inflates its price (x10, as in x402#3866) needs a human before it is paid.",
    setup: "priceJumpFactor 2; the seller asks $0.01 on the first call and $0.10 on the second",
    async run(say) {
      const w = await world({
        policyText: policy("priceJumpFactor: 2", "  hold: false"),
        sellers: { greedy: [{ path: "/report", price: (call) => (call === 0 ? "0.01" : "0.10") }] },
      });
      try {
        const first = await w.call(`${w.urls.greedy}/report`);
        const second = await w.call(`${w.urls.greedy}/report`);
        const body = await second.json();
        say(`call 1 -> ${first.status}; call 2 -> ${second.status} ${body.error} (${body.reasons?.[0]?.code})`);
        say(`settled: ${w.settlements.map((s) => usd(s.amount)).join(", ")}`);
        assert.equal(first.status, 200);
        assert.equal(second.status, 402);
        assert.equal(body.error, "spendctl_approval_required");
        assert.equal(body.reasons[0].code, "price_jump");
        assert.deepEqual(
          w.settlements.map((s) => s.amount),
          ["10000"],
        );
      } finally {
        await w.close();
      }
    },
  },
  {
    id: "S10",
    rule: "A retried request with the same Idempotency-Key is not paid twice.",
    setup:
      "roomy budget, $0.01 a call; five requests with one key at the same moment, a retry, a new key, then three without a key",
    async run(say) {
      const w = await world({
        policyText: policy('budget: { daily: "1.00" }'),
        sellers: { weather: [{ path: "/weather", price: "0.01" }] },
      });
      try {
        const url = `${w.urls.weather}/weather?city=Tokyo`;
        const key = (value) => ({ "idempotency-key": value });
        const burst = await Promise.all(Array.from({ length: 5 }, () => w.call(url, key("order-42"))));
        const paid = burst.filter((response) => response.status === 200).length;
        const duplicates = burst.filter((response) => response.status === 409);
        const codes = await Promise.all(duplicates.map(async (response) => (await response.json()).reasons?.[0]?.code));
        say(
          `five at once, one key -> 200 x${paid}, 409 x${duplicates.length} (${codes[0]}); settled ${w.settlements.length}`,
        );
        const settledAfterBurst = w.settlements.length;
        const retry = await w.call(url, key("order-42"));
        const fresh = await w.call(url, key("order-43"));
        say(`retry with that key -> ${retry.status}; a new key -> ${fresh.status}; settled ${w.settlements.length}`);
        const settledWithKeys = w.settlements.length;
        // The contrast: without a key the sidecar has nothing to tell the requests apart by, so each is a purchase.
        const bare = await Promise.all(Array.from({ length: 3 }, () => w.call(url)));
        say(
          `three at once, no key -> ${bare.map((response) => response.status).join(", ")}; settled ${w.settlements.length} (no key, no deduplication)`,
        );
        assert.equal(paid, 1);
        assert.equal(duplicates.length, 4);
        assert.deepEqual([...new Set(codes)], ["duplicate_request"]);
        assert.equal(settledAfterBurst, 1);
        assert.equal(retry.status, 409);
        assert.equal(fresh.status, 200);
        assert.equal(settledWithKeys, 2);
        assert.deepEqual(
          bare.map((response) => response.status),
          [200, 200, 200],
        );
        assert.equal(w.settlements.length, 5);
      } finally {
        await w.close();
      }
    },
  },
  {
    id: "S14",
    rule: "Concurrent requests can never overspend a budget, not even by one payment.",
    setup: "daily budget $0.05; twelve requests of $0.01 each, sent at the same moment",
    async run(say) {
      const w = await world({
        policyText: policy('budget: { daily: "0.05" }'),
        sellers: { weather: [{ path: "/weather", price: "0.01" }] },
      });
      try {
        const responses = await Promise.all(
          Array.from({ length: 12 }, (_, i) => w.call(`${w.urls.weather}/weather?city=c${i}`)),
        );
        const statuses = responses.map((response) => response.status);
        const paid = statuses.filter((status) => status === 200).length;
        const refused = statuses.filter((status) => status === 402).length;
        say(`200 x${paid}, 402 x${refused}; settled ${w.settlements.length} payments; ledger ${usd(w.spent())}`);
        assert.equal(paid, 5);
        assert.equal(refused, 7);
        assert.equal(w.settlements.length, 5);
        assert.equal(w.spent(), 50_000n);
      } finally {
        await w.close();
      }
    },
  },
  {
    id: "S21",
    rule: "A seller that raises its price a little at a time cannot take more than its endpointBudget from an agent; the agent's other endpoints keep working.",
    setup:
      "priceJumpFactor 2, endpointBudget $0.03 a day for the seller; it asks $0.01, $0.014, $0.0196 (x1.4 each time)",
    async run(say) {
      const w = await world({
        policyText: policy(
          'budget: { daily: "1.00" }\npriceJumpFactor: 2\nendpointBudget: { "{greedy}": { daily: "0.03" } }',
        ),
        sellers: {
          greedy: [{ path: "/report", price: (call) => ["0.01", "0.014", "0.0196"][call] ?? "0.03" }],
          weather: [{ path: "/weather", price: "0.01" }],
        },
      });
      try {
        const url = `${w.urls.greedy}/report`;
        const statuses = [(await w.call(url)).status, (await w.call(url)).status];
        const third = await w.call(url);
        const body = await third.json();
        say(
          `calls 1-2 -> ${statuses.join(", ")}; call 3 -> ${third.status} ${body.error} (${body.reasons?.[0]?.code})`,
        );
        say(`"${body.message}"`);
        const elsewhere = await w.call(`${w.urls.weather}/weather?city=Tokyo`);
        say(
          `another seller afterwards -> ${elsewhere.status}; settled: ${w.settlements.map((s) => usd(s.amount)).join(", ")}`,
        );
        assert.deepEqual(statuses, [200, 200]);
        assert.equal(third.status, 402);
        assert.equal(body.error, "spendctl_denied");
        assert.equal(body.reasons[0].code, "endpoint_daily_exceeded");
        assert.equal(elsewhere.status, 200);
        assert.deepEqual(
          w.settlements.map((s) => s.amount),
          ["10000", "14000", "10000"],
        );
        assert.equal(w.spent(), 34_000n);
      } finally {
        await w.close();
      }
    },
  },
];

/** The version that was installed next to this file: the packages do not export their package.json. */
function version(name) {
  try {
    return JSON.parse(readFileSync(new URL(`./node_modules/${name}/package.json`, import.meta.url), "utf8")).version;
  } catch {
    return "(version not found)";
  }
}
console.log(
  `@spendctl/proxy ${version("@spendctl/proxy")}, @spendctl/core ${version("@spendctl/core")}, node ${process.version}\n`,
);

let failed = 0;
for (const scenario of scenarios) {
  console.log(`${scenario.id}  ${scenario.rule}`);
  console.log(`     setup: ${scenario.setup}`);
  try {
    await scenario.run((line) => console.log(`     observed: ${line}`));
    console.log("     PASS\n");
  } catch (error) {
    failed += 1;
    console.log(`     FAIL: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}\n`);
  }
}
console.log(failed ? `${failed} of ${scenarios.length} scenarios failed` : `all ${scenarios.length} scenarios passed`);
process.exit(failed ? 1 : 0);
