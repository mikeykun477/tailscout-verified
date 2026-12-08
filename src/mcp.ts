/**
 * MCP helper for the hosted Concordium Agent Registry MCP server.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export const MCP_URL = "https://agent-registry-mcp.concordium.com/mcp";

export async function connectMcp(): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL));
  const client = new Client({ name: "tailscout-verified", version: "0.1.0" }, { capabilities: {} });
  await client.connect(transport, { timeout: 300000 });
  return client;
}

export async function callTool(client: Client, name: string, args: Record<string, unknown>): Promise<any> {
  const res: any = await client.callTool({ name, arguments: args }, undefined, { timeout: 300000 });
  const text = (res.content ?? [])
    .filter((c: any) => c.type === "text")
    .map((c: any) => c.text)
    .join("\n");
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text, structuredContent: res.structuredContent };
  }
}

if (process.argv[1]?.endsWith("mcp.ts")) {
  const client = await connectMcp();
  const tools = await client.listTools();
  console.log("tools:", tools.tools.map((t) => t.name).join(", "));
  for (const t of tools.tools) {
    console.log(`\n== ${t.name} ==`);
    console.log(JSON.stringify(t.inputSchema, null, 1).slice(0, 1200));
  }
  await client.close();
}
