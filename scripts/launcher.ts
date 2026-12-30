// [[B13]] aiInScope, [[B18]] safeToShare, [[mcp-server#The launcher]]
// The Claude plugin's program: tells the AI app what Solenoid offers, and hands each call to the Solenoid that is open,
// opening it at the first one. It works nothing out and touches no graph itself.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { version } from "../package.json";
import { INSTRUCTIONS, TOOLS, type ToolAnswer } from "../src/graph/agent/tools";

// The Claude desktop app opens with 2025-11-25; the entry goes when it speaks 2026-07-28 ([[mcp-server]]).
const PROTOCOLS = ["2026-07-28", "2025-11-25"];
/** `solenoid-channel`'s VERSION. */
const CHANNEL = 1;
const CONNECT_MS = 2_000;
const OPEN_MS = 60_000;
/** The app ends a job at 60 seconds itself; a person deciding whether to allow it may take longer. */
const ANSWER_MS = 5 * 60_000;

/** The desktop app's own data folder, as Tauri places it for `com.solenoid.app`. */
function appFolder(): string {
  const id = "com.solenoid.app";
  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), "AppData", "Local"), id);
  if (process.platform === "darwin") return path.join(homedir(), "Library", "Application Support", id);
  return path.join(process.env.XDG_DATA_HOME ?? path.join(homedir(), ".local", "share"), id);
}

interface Note { v: number; at: string; key: string; exe: string; app: string }
function note(): Note | null {
  try { return JSON.parse(readFileSync(path.join(appFolder(), "agent.json"), "utf8")) as Note; } catch { return null; }
}

/** One connection to the app that is open, its calls answered by their ids. */
class Line {
  private calls = new Map<number, (a: ToolAnswer) => void>();
  private next = 0;
  private rest = "";
  open = true;
  constructor(private socket: Socket) {
    socket.setEncoding("utf8");
    socket.on("data", (text: string) => { this.take(text); });
    socket.on("close", () => {
      this.open = false;
      for (const end of this.calls.values()) end({ ok: false, text: "Solenoid closed before it answered." });
      this.calls.clear();
    });
  }
  private take(text: string): void {
    this.rest += text;
    for (let i = this.rest.indexOf("\n"); i >= 0; i = this.rest.indexOf("\n")) {
      const { id, answer } = JSON.parse(this.rest.slice(0, i)) as { id: number; answer: ToolAnswer };
      this.rest = this.rest.slice(i + 1);
      this.calls.get(id)?.(answer);
      this.calls.delete(id);
    }
  }
  call(tool: string, input: unknown, signal: AbortSignal): Promise<ToolAnswer> {
    const id = ++this.next;
    return new Promise((resolve) => {
      const stop = (why: string) => { if (!this.calls.delete(id)) return; if (this.open) this.socket.write(`${JSON.stringify({ cancel: id })}\n`); done({ ok: false, text: why }); };
      const abort = () => { stop("Cancelled."); };
      const timer = setTimeout(() => { stop("Solenoid didn't answer in five minutes."); }, ANSWER_MS);
      const done = (a: ToolAnswer) => { clearTimeout(timer); signal.removeEventListener("abort", abort); resolve(a); };
      this.calls.set(id, done);
      signal.addEventListener("abort", abort, { once: true });
      this.socket.write(`${JSON.stringify({ id, tool, input })}\n`);
    });
  }
}

/** Reaches the app the note names; null when none answers there. */
function reach(n: Note): Promise<Line | null> {
  return new Promise((resolve, reject) => {
    const socket = connect(n.at);
    const none = () => { clearTimeout(timer); socket.destroy(); resolve(null); };
    const timer = setTimeout(none, CONNECT_MS);
    let said = "";
    socket.on("error", none);
    socket.on("close", none);
    socket.on("connect", () => socket.write(`${JSON.stringify({ v: CHANNEL, key: n.key })}\n`));
    socket.on("data", (d: Buffer) => {
      said += d.toString("utf8");
      const end = said.indexOf("\n");
      if (end < 0) return;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.on("error", () => { /* its close is what counts */ });
      const hello = JSON.parse(said.slice(0, end)) as { ok: boolean; app: string };
      if (!hello.ok) { socket.destroy(); reject(new Error(`This plugin and Solenoid ${hello.app} don't speak the same way. Update both.`)); return; }
      resolve(new Line(socket));
    });
  });
}

let line: Line | null = null;
let reaching: Promise<Line> | null = null;

async function open(): Promise<Line> {
  const first = note();
  const there = first && first.v === CHANNEL ? await reach(first) : null;
  if (there) return there;
  if (!first) throw new Error("Solenoid isn't here, or is older than this plugin. Install the newest Solenoid, open it once, and try again.");
  if (first.v !== CHANNEL) throw new Error("This plugin and Solenoid don't speak the same way. Update both.");
  if (!existsSync(first.exe)) throw new Error(`Solenoid has moved from ${first.exe}. Open it once, and try again.`);
  startApp(first.exe);
  for (const until = Date.now() + OPEN_MS; Date.now() < until;) {
    await new Promise((go) => setTimeout(go, 250));
    const n = note();
    const now = n && n.at !== first.at ? await reach(n) : null;
    if (now) return now;
  }
  throw new Error("Solenoid didn't open. Open it, and try again.");
}

/** Starts the app as the person would. On Windows Explorer starts it: the Claude app comes as an MSIX package, and a
 *  child of its own could share its redirected AppData, which holds other documents, and close when it does. */
function startApp(exe: string): void {
  // Where an Electron app runs this as Node, what makes it one must not reach the app it opens.
  const { ELECTRON_RUN_AS_NODE: _e, NODE_OPTIONS: _n, ...env } = process.env;
  const app = process.platform === "win32"
    ? spawn(path.join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "explorer.exe"), [`"${exe}"`], { detached: true, stdio: "ignore", env, windowsVerbatimArguments: true })
    : spawn(exe, [], { detached: true, stdio: "ignore", env });
  app.on("error", () => { /* told when nothing answers */ }).unref();
}

async function connected(): Promise<Line> {
  if (line?.open) return line;
  reaching ??= open().finally(() => { reaching = null; });
  return (line = await reaching);
}

serveStdio(() => {
  const server = new McpServer({ name: "solenoid", title: "Solenoid", version }, { instructions: INSTRUCTIONS, supportedProtocolVersions: PROTOCOLS });
  for (const [name, { title, description, input, annotations }] of Object.entries(TOOLS)) {
    server.registerTool(name, { title, description, inputSchema: input, annotations }, async (args: unknown, ctx: { mcpReq: { signal: AbortSignal } }): Promise<CallToolResult> => {
      const answer = await connected().then((l) => l.call(name, args, ctx.mcpReq.signal), (e: unknown): ToolAnswer => ({ ok: false, text: e instanceof Error ? e.message : String(e) }));
      return { content: [{ type: "text", text: answer.text }], ...(answer.ok ? {} : { isError: true }) };
    });
  }
  return server;
}, { onerror: (e) => { console.error(e.message); } });
process.stdin.on("end", () => process.exit(0));
