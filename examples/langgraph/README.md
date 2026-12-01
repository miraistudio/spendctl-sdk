# LangGraph (JS) + spendctl

Two tools backed by `AgentClient` from `@spendctl/client`: `fetch_paid_url` and `check_budget`, given to a prebuilt ReAct agent.

```sh
npm ci
ANTHROPIC_API_KEY=... npm start
```

Setup (the sidecar and the mock sellers) and what is and is not real money: [examples/README.md](../README.md). Walk-through: <https://spendctl.dev/docs/langgraph/>.
