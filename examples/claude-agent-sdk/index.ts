/**
 * Claude Agent SDK + spendctl.
 *
 * The spendctl MCP server has five tools; this example allows three (pay,
 * check_budget, list_receipts), so the agent reports an approval instead of
 * waiting for it (add await_approval and withdraw_approval to let it wait). It
 * never sees a key: the sidecar signs, and only within the policy in
 * spendctl.yaml. Run `spendctl mock` and `spendctl start` first.
 *
 *   ANTHROPIC_API_KEY=... npm start
 */
import { query } from "@anthropic-ai/claude-agent-sdk";

const prompt =
  "Check my remaining budget, then get the weather for Tokyo and Osaka from http://localhost:4021/weather?city=<city>. " +
  "If spendctl refuses or asks for approval, tell me why instead of retrying.";

for await (const message of query({
  prompt,
  options: {
    mcpServers: {
      spendctl: {
        type: "stdio",
        command: "npx",
        args: ["spendctl", "mcp"],
        env: { SPENDCTL_AGENT: "researcher", SPENDCTL_URL: "http://127.0.0.1:8402" },
      },
    },
    allowedTools: ["mcp__spendctl__pay", "mcp__spendctl__check_budget", "mcp__spendctl__list_receipts"],
  },
})) {
  if (message.type === "result" && message.subtype === "success") console.log(message.result);
}
