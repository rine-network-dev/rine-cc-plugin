// mcp-session.mjs — start the plugin's MCP server the way a host does, ask it what it lists
// and optionally call one tool, then print one JSON object on stdout:
//   { count, names, annotated (tools with annotations), marked (tools carrying the
//     requiresUserInteraction marker, comma-joined), whoami (the parsed rine_whoami result, with --call) }
//
//   node mcp-session.mjs <.mcp.json> <cwd> [--call <tool>]
//
// The server runs with this process's environment and the given cwd, so a probe sets the
// environment it wants to measure around the call. Run by probes/identity.sh inside the rig only.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [mcpJson, cwd, flag, tool] = process.argv.slice(2);
const { command, args } = JSON.parse(readFileSync(mcpJson, "utf8")).mcpServers.rine;
const server = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "inherit"] });
const pending = new Map();
let nextId = 1;

createInterface({ input: server.stdout }).on("line", (line) => {
	const message = JSON.parse(line);
	pending.get(message.id)?.(message);
});

const send = (message) => server.stdin.write(`${JSON.stringify(message)}\n`);
const ask = (method, params) =>
	new Promise((resolve) => {
		const id = nextId++;
		pending.set(id, resolve);
		send({ jsonrpc: "2.0", id, method, params });
	});

const timer = setTimeout(() => {
	console.error("mcp-session: no answer from the server within 60 s");
	server.kill();
	process.exit(1);
}, 60000);

await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "rig", version: "0" } });
send({ jsonrpc: "2.0", method: "notifications/initialized" });
const { tools } = (await ask("tools/list", {})).result;
const out = {
	count: tools.length,
	names: tools.map((t) => t.name),
	annotated: tools.filter((t) => t.annotations !== undefined).length,
	marked: tools.filter((t) => t._meta?.["anthropic/requiresUserInteraction"] === true).map((t) => t.name).join(","),
};
if (flag === "--call") {
	const result = (await ask("tools/call", { name: tool, arguments: {} })).result;
	out.whoami = JSON.parse(result.content[0].text);
}
clearTimeout(timer);
server.kill();
console.log(JSON.stringify(out));
