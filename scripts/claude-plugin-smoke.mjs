// [[B13]] aiInScope, [[mcp-server#The Claude plugin]]
// `node scripts/claude-plugin-smoke.mjs <unpacked plugin>`: starts the server as the Claude desktop app does, from
// `.mcp.json` with nothing filled in but the plugin's own folder, then runs, saves and reads back a graph.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const root = path.resolve(process.argv[2] ?? "dist-claude-plugin/solenoid");
const { command, args } = JSON.parse(readFileSync(path.join(root, ".mcp.json"), "utf8")).mcpServers.solenoid;
const filled = args.map((a) => a.replaceAll("${CLAUDE_PLUGIN_ROOT}", root));
const left = filled.find((a) => a.includes("${"));
if (left) throw new Error(`.mcp.json asks for ${left}, which the desktop app doesn't fill in: it never starts the server.`);
if (JSON.parse(readFileSync(path.join(root, ".claude-plugin/plugin.json"), "utf8")).userConfig) throw new Error("plugin.json has userConfig, which the desktop app doesn't take.");

const home = mkdtempSync(path.join(tmpdir(), "solenoid-plugin-"));
// The desktop app's protocol, then Claude Code's.
const PROTOCOLS = ["2025-11-25", "2026-07-28"];

async function tryOn(protocol) {
  const client = protocol === "2025-11-25"
    ? new Client({ name: "smoke", version: "1" }, { supportedProtocolVersions: [protocol] })
    : new Client({ name: "smoke", version: "1" }, { versionNegotiation: { mode: { pin: protocol } } });
  try {
    await client.connect(new StdioClientTransport({ command, args: filled, cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home } }));
    const call = async (name, input) => {
      const r = await client.callTool({ name, arguments: input });
      const text = r.content.map((c) => c.text).join("\n");
      if (r.isError) throw new Error(`${name}: ${text}`);
      return text;
    };
    const graph = 'Price: ValueInputNode label="Price" value="25"\nQty: ValueInputNode label="Qty" value="4"\nTotal: ArithmeticNode op="mul" a<-Price.value b<-Qty.value\n---\n{ "v": 2 }\n';
    await call("save_graph", { graph, file: protocol });
    const total = JSON.parse(await call("run_graph", { graph: await call("read_graph", { file: `${protocol}.json` }), out: ["Total"], set: { Qty: 10 } })).Total?.result;
    if (total !== 250) throw new Error(`the saved graph's Total came out ${total}`);
    await call("edit_graph", { file: `${protocol}.json`, cards: ['Twice: ArithmeticNode op="mul" a<-Total.result lit:b=2'] });
    if (!(await call("read_graph", { file: `${protocol}.json` })).includes("Twice:")) throw new Error("the edit isn't in the saved graph");
    console.log(`Claude plugin: started, saved, read back, ran and edited a graph over ${protocol} on ${process.platform}, Node ${process.versions.node}`);
  } finally {
    await client.close().catch(() => {});
  }
}

try {
  for (const protocol of PROTOCOLS) await tryOn(protocol);
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
