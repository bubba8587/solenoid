// [[B13]] aiInScope, [[B18]] safeToShare, [[mcp-server#The channel]]
// The window's end of the channel `agent.rs` keeps: a call comes as an event, its answer goes back as a command.
import { diskBacked } from "../desktopDocs";

interface Call { ticket: number; call: { tool?: unknown; input?: unknown } }

export async function startAgentBridge(): Promise<void> {
  if (!diskBacked()) return;
  const [{ invoke }, { listen }] = await Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event")]);
  const running = new Map<number, AbortController>();
  await listen<number>("solenoid://agent-cancel", ({ payload }) => { running.get(payload)?.abort(); });
  await listen<Call>("solenoid://agent", ({ payload: { ticket, call } }) => {
    const stop = new AbortController();
    running.set(ticket, stop);
    void (async () => {
      // The tools, their schemas and the worker load with the first call: a person without the plugin never does.
      const answer = await import("./agentTools").then(({ answerAgent }) => answerAgent(call, stop.signal, () => invoke("agent_to_front")))
        .catch((e: unknown) => ({ ok: false, text: e instanceof Error ? e.message : String(e) }));
      running.delete(ticket);
      await invoke("agent_answer", { ticket, answer });
    })().catch((e) => { console.error("[solenoid] answering the AI app failed", e); });
  });
  await invoke("agent_ready");
}
