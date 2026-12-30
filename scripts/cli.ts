// The `solenoid` command (`npm run build:cli` → dist-cli/solenoid.mjs, one Node file beside the engine's wasm): what
// an agent or a script needs to build and run a graph with only Node installed.
//   solenoid guide                               how a graph is written: the text form and the socket types
//   solenoid cards [--list | --card <words…>]   the cards: every one on a line, or the named ones in full
//   solenoid validate <graph> [--json | --text]  check a text-form or JSON graph; the flags print it as the JSON save or the text form
//   solenoid run <graph> [--set name=value]… [--out name]… [--vault <path>] [--data <folder>] [--raw]
//   solenoid run --formula '<formula>' [--set name=number]…
//   solenoid mcp [--graphs <folder>] [--vault <path>] [--data <folder>]   the same, as tools for an AI app
import { readFileSync } from "node:fs";
import { loadWasmEngineSync, wasmUrl } from "../src/graph/engineWasm";
import { isEntry } from "./entry";
import { main as cards, warm } from "./ai-grounding";
import { main as validate } from "./validate-graph";
import { main as run } from "./run-graph";
import { main as mcp } from "./mcp";
import { main as edit } from "./edit-graph";

const USAGE = `solenoid: build and run Solenoid graphs without the app

  solenoid guide                         how a graph is written: one card per line, typed cables (start here)
  solenoid cards --list                  every card on a line: class, name, what it does
  solenoid cards --card join sort        those cards in full: sockets, settings and their choices
  solenoid validate model.txt            check a graph (text form or JSON); --json prints the JSON the app opens,
                                         --text a saved graph's text form
  solenoid run model.txt --out Total     run it and print that card's outputs as JSON
      --set Name=value   type into an input card first      --vault <path>   an Obsidian vault for the vault cards
      --data <folder>    the folder Local File reads         --raw            the engine's own values
      --scripts          run its scripts, which can do anything you can   --untrusted  hold the network too
  solenoid run --formula 'PMT(rate / 12, 60, 10000)' --set rate=0.05
  solenoid mcp                           an MCP server: the commands above as tools for Claude and other AI apps
      --graphs <folder>  list, read and save graphs there    --vault, --data   as for run
      --access <file>    read the vault and data folders to allow from this file`;

/** For the MCP server: loads what every command needs, then takes one command from standard input and ends with it. */
async function waitForCommand(): Promise<void> {
  warm();
  let said = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) said += chunk;
  // The server went before it had a command.
  if (said) await main(JSON.parse(said) as string[]);
}

export async function main(args: string[]): Promise<void> {
  const [command, ...rest] = args;
  if (!command || command === "help" || command === "--help" || command === "-h") { console.log(USAGE); return; }
  if (command === "mcp") { mcp(rest); return; }
  // Every other command builds cards, and a card needs the engine.
  loadWasmEngineSync(readFileSync(wasmUrl));
  if (command === "wait") { await waitForCommand(); return; }
  if (command === "guide") cards(["--guide"]);
  else if (command === "cards") cards(rest);
  else if (command === "validate") validate(rest);
  else if (command === "run") await run(rest);
  else if (command === "edit") await edit(rest);
  // A bare graph file runs, as the bundle did when it was the runner alone.
  else await run(args);
}

if (isEntry("cli") || isEntry("solenoid")) {
  await main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
