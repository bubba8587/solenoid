// `npm run claude-plugin:build` → dist-claude-plugin/solenoid.plugin: the MCP server and its skill as one file a person
// uploads to Claude ([[mcp-server#The Claude plugin]]). Runs after `npm run build:cli`.
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "..");
const out = path.join(repo, "dist-claude-plugin");
const dir = path.join(out, "solenoid");
rmSync(out, { recursive: true, force: true });
cpSync(path.join(repo, "scripts/claude-plugin"), dir, { recursive: true });
cpSync(path.join(repo, "dist-cli"), path.join(dir, "server"), { recursive: true });
cpSync(path.join(repo, "LICENSE"), path.join(dir, "LICENSE"));
const manifest = path.join(dir, ".claude-plugin/plugin.json");
// A release build is named for its release; a manifest's version has three parts, so 1.7-preview.2 is 1.7.0-preview.2.
const version = (process.env.SOLENOID_RELEASE || JSON.parse(readFileSync(path.join(repo, "package.json"), "utf8")).version)
  .replace(/^(\d+\.\d+)(?=-|$)/, "$1.0");
writeFileSync(manifest, `${JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version }, null, 2)}\n`);
execFileSync("zip", ["-qr", "-X", path.join(out, "solenoid.plugin"), "."], { cwd: dir });
console.log(`dist-claude-plugin/solenoid.plugin: Solenoid ${version}`);
