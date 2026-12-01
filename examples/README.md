# Examples

| Folder | What it shows | Needs |
| --- | --- | --- |
| [`guarantees`](guarantees) | Four rows of the sidecar's "What is guaranteed" table, run against the packages on npm | nothing but Node.js |
| [`claude-agent-sdk`](claude-agent-sdk) | A Claude Agent SDK agent that pays through the spendctl MCP server | a running sidecar, `ANTHROPIC_API_KEY` |
| [`openai-agents`](openai-agents) | An OpenAI Agents SDK agent with a function tool that fetches through the sidecar | a running sidecar, `OPENAI_API_KEY` |
| [`langgraph`](langgraph) | A LangGraph (JS) agent with a paid-fetch tool and a budget tool | a running sidecar, `ANTHROPIC_API_KEY` |

## The three agent examples

Each is one file. The agent gets a tool; the tool goes through the sidecar; the sidecar holds the key and the policy. The model never sees a key, and a refusal comes back as text it can act on.

Start the sidecar and the mock sellers first ([Quickstart](https://spendctl.dev/docs/quickstart/)):

```sh
npx spendctl init
npx spendctl mock      # terminal 1: two mock paid APIs on localhost
npx spendctl start     # terminal 2: the sidecar on 127.0.0.1:8402
```

Then, in the example's folder:

```sh
npm ci
ANTHROPIC_API_KEY=... npm start     # OPENAI_API_KEY for openai-agents
```

With the mock sellers nothing real is paid: the key is a throwaway and the facilitator is a mock. The model calls are real and are billed by the model provider.

The examples are type-checked in CI against the pinned framework versions. They are not run there, because that needs a model API key.

Longer walk-throughs: [Claude Agent SDK](https://spendctl.dev/docs/claude-agent-sdk/), [OpenAI Agents SDK](https://spendctl.dev/docs/openai-agents/), [LangGraph](https://spendctl.dev/docs/langgraph/).
