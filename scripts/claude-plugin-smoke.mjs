// [[B13]] aiInScope, [[mcp-server#The Claude plugin]]
// `node scripts/claude-plugin-smoke.mjs <unpacked plugin>`: starts the launcher as the Claude desktop app does, from
// `.mcp.json` with nothing filled in but the plugin's own folder. With no Solenoid it must say so; with a stand-in at the
// channel's end, a call must reach it and its answer come back, over each protocol revision.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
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

const win = process.platform === "win32", mac = process.platform === "darwin";
const home = mkdtempSync(path.join(tmpdir(), "solenoid-plugin-"));
const local = path.join(home, "local");
const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: local, XDG_DATA_HOME: local };
const folder = path.join(mac ? path.join(home, "Library/Application Support") : local, "com.solenoid.app");
const at = win ? `\\\\.\\pipe\\solenoid-smoke-${process.pid}` : path.join(home, "s.sock");
const key = "k".repeat(64);

const app = createServer((socket) => {
  let rest = "", known = false;
  socket.setEncoding("utf8");
  socket.on("error", () => { /* the launcher went */ });
  socket.on("data", (d) => {
    rest += d;
    for (let i = rest.indexOf("\n"); i >= 0; i = rest.indexOf("\n")) {
      const m = JSON.parse(rest.slice(0, i));
      rest = rest.slice(i + 1);
      if (!known) { known = m.key === key; socket.write(`${JSON.stringify({ ok: known, v: 1, app: "0" })}\n`); continue; }
      socket.write(`${JSON.stringify({ id: m.id, answer: { ok: true, text: `${m.tool} ${JSON.stringify(m.input)}` } })}\n`);
    }
  });
});

async function tryOn(protocol) {
  const client = protocol === "2025-11-25"
    ? new Client({ name: "smoke", version: "1" }, { supportedProtocolVersions: [protocol] })
    : new Client({ name: "smoke", version: "1" }, { versionNegotiation: { mode: { pin: protocol } } });
  try {
    await client.connect(new StdioClientTransport({ command, args: filled, cwd: home, env }));
    const { tools } = await client.listTools();
    if (!tools.some((t) => t.name === "edit_graph")) throw new Error("the launcher doesn't offer edit_graph");
    // Past these a client cuts the text short: 2,048 characters in some, 4,096 in Claude Code today.
    const told = client.getInstructions()?.length ?? 0, long = tools.filter((t) => (t.description?.length ?? 0) > 2_000).map((t) => t.name);
    if (told === 0 || told > 2_000) throw new Error(`the instructions are ${told} characters, and may be 1 to 2,000`);
    if (long.length) throw new Error(`the descriptions of ${long.join(", ")} are over 2,000 characters`);
    const call = async () => { const r = await client.callTool({ name: "calculate", arguments: { formula: "1+1" } }); return { error: !!r.isError, text: r.content[0].text }; };
    rmSync(path.join(folder, "agent.json"), { force: true });
    const alone = await call();
    if (!alone.error || !/Install the newest Solenoid/.test(alone.text)) throw new Error(`with no Solenoid it said: ${alone.text}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "agent.json"), JSON.stringify({ v: 1, at, key, exe: "none", app: "0" }));
    const met = await call();
    if (met.error || met.text !== 'calculate {"formula":"1+1"}') throw new Error(`through the channel it said: ${met.text}`);
    console.log(`Claude plugin: started, and reached its app over ${protocol} on ${process.platform}, Node ${process.versions.node}`);
  } finally {
    await client.close().catch(() => {});
  }
}

try {
  await new Promise((up, no) => { app.on("error", no); app.listen(at, up); });
  // The desktop app's protocol, then Claude Code's.
  for (const protocol of ["2025-11-25", "2026-07-28"]) await tryOn(protocol);
} finally {
  app.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(0);
