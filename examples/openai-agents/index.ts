/**
 * OpenAI Agents SDK + spendctl.
 *
 * A function tool that fetches through the spendctl sidecar. Payment, budgets and
 * approvals happen in the sidecar, outside the model's reach.
 *
 *   OPENAI_API_KEY=... npm start
 */
import { Agent, run, tool } from "@openai/agents";
import { readRefusal, wrapFetch } from "@spendctl/client";
import { z } from "zod";

const paidFetch = wrapFetch({ agent: "researcher" });

const fetchPaid = tool({
  name: "fetch_paid_url",
  description: "GET a URL that may charge per request (HTTP 402). spendctl enforces the budget; refusals explain why.",
  parameters: z.object({ url: z.string().url() }),
  execute: async ({ url }) => {
    const response = await paidFetch(url);
    const refusal = await readRefusal(response);
    if (refusal) return `Not paid: ${refusal.message}`;
    return `${response.headers.get("x-spendctl-amount") ?? "free"} · ${await response.text()}`;
  },
});

const agent = new Agent({
  name: "Researcher",
  instructions: "Use fetch_paid_url for paid data. Never try to work around a refusal.",
  tools: [fetchPaid],
});

const result = await run(agent, "What's the weather in Tokyo? Use http://localhost:4021/weather?city=Tokyo");
console.log(result.finalOutput);
