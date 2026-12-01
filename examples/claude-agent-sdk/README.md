# Claude Agent SDK + spendctl

The agent is given the spendctl MCP server (`npx spendctl mcp`) and three of its tools: `pay`, `check_budget` and `list_receipts`. It pays for two mock weather calls and reports a refusal or an approval request instead of retrying. For MCP clients, set `approvals.hold: false` in `spendctl.yaml`, so a held payment returns its approval id at once.

```sh
npm ci
ANTHROPIC_API_KEY=... npm start
```

Setup (the sidecar and the mock sellers) and what is and is not real money: [examples/README.md](../README.md). Walk-through: <https://spendctl.dev/docs/claude-agent-sdk/>.
