# OpenAI Agents SDK + spendctl

A function tool, `fetch_paid_url`, fetches through the sidecar with `wrapFetch` from `@spendctl/client` and turns a refusal into text with `readRefusal`.

```sh
npm ci
OPENAI_API_KEY=... npm start
```

Setup (the sidecar and the mock sellers) and what is and is not real money: [examples/README.md](../README.md). Walk-through: <https://spendctl.dev/docs/openai-agents/>.
