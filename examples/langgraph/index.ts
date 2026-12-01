/**
 * LangGraph (JS) + spendctl.
 *
 *   ANTHROPIC_API_KEY=... npm start
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { tool } from "@langchain/core/tools";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { AgentClient, readRefusal } from "@spendctl/client";
import { z } from "zod";

const spendctl = new AgentClient({ agent: "researcher" });

const fetchPaid = tool(
  async ({ url }) => {
    const response = await spendctl.fetch(url);
    const refusal = await readRefusal(response);
    return refusal ? `Not paid: ${refusal.message}` : await response.text();
  },
  {
    name: "fetch_paid_url",
    description: "GET a URL that may charge per request (HTTP 402). Budget and approvals are enforced by spendctl.",
    schema: z.object({ url: z.string().url() }),
  },
);

const checkBudget = tool(async () => JSON.stringify(await spendctl.budget()), {
  name: "check_budget",
  description: "Remaining spend for this agent.",
  schema: z.object({}),
});

const agent = createReactAgent({
  llm: new ChatAnthropic({ model: "claude-sonnet-5-5" }),
  tools: [fetchPaid, checkBudget],
});

const result = await agent.invoke({
  messages: [
    {
      role: "user",
      content: "Check my budget, then get the weather in Tokyo from http://localhost:4021/weather?city=Tokyo",
    },
  ],
});
console.log(result.messages.at(-1)?.content);
