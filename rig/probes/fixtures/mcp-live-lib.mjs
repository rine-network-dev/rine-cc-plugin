// mcp-live-lib.mjs — what the live MCP cases share: the plugin's MCP server started the way a host starts
// it (the command and args of the shipped .mcp.json, with this tree's build seeded behind the pin), a
// client that can answer the server's questions (MCP elicitation), and PASS/FAIL rows on stdout in the
// format probes/mcp-live.sh turns into assertions. Imported by the cases; never run directly.

import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const CALL_TIMEOUT_MS = 120000;

/** One row the shell reads: `KIND<TAB>message`, one line. */
const row = (kind, message) => console.log(`${kind}\t${String(message).replace(/\s+/g, " ").slice(0, 400)}`);
export const info = (message) => row("INFO", message);
export const pass = (message) => row("PASS", message);
export const fail = (message) => row("FAIL", message);

/** Asserts `ok`; on failure the row carries `detail`, which should be what the call returned. */
export function check(label, ok, detail = "") {
	if (ok) pass(label);
	else fail(`${label}${detail === "" ? "" : ` :: ${detail}`}`);
	return ok;
}

/** Asserts two values are equal; the failure row names both. */
export function expectEqual(label, actual, wanted) {
	return check(label, actual === wanted, `got ${JSON.stringify(actual)}, wanted ${JSON.stringify(wanted)}`);
}

/**
 * Starts the MCP server of `mcpJson` in `cwd` with `env` added to this process's, and returns a session.
 * `elicit(message)` answers the server's questions with true (accept) or false (decline); with no
 * handler the client declares no `elicitation` capability, so the server cannot ask.
 */
export async function startMcp({ mcpJson, cwd, env, elicit }) {
	const { command, args } = JSON.parse(readFileSync(mcpJson, "utf8")).mcpServers.rine;
	mkdirSync(cwd, { recursive: true });
	const server = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "inherit"] });
	const pending = new Map();
	const questions = [];
	let nextId = 1;
	const send = (message) => server.stdin.write(`${JSON.stringify(message)}\n`);

	createInterface({ input: server.stdout }).on("line", (line) => {
		const message = JSON.parse(line);
		if (message.method === "elicitation/create" && elicit !== undefined) {
			questions.push(message.params.message);
			send({ jsonrpc: "2.0", id: message.id, result: { action: elicit(message.params.message) ? "accept" : "decline" } });
		} else if (message.id !== undefined) pending.get(message.id)?.(message);
	});

	const ask = (method, params) =>
		new Promise((resolve, reject) => {
			const id = nextId++;
			const timer = setTimeout(() => reject(new Error(`${method} got no answer in ${CALL_TIMEOUT_MS / 1000} s`)), CALL_TIMEOUT_MS);
			pending.set(id, (message) => {
				clearTimeout(timer);
				resolve(message);
			});
			send({ jsonrpc: "2.0", id, method, params });
		});

	const capabilities = elicit === undefined ? {} : { elicitation: {} };
	await ask("initialize", { protocolVersion: "2025-06-18", capabilities, clientInfo: { name: "rig-live", version: "0" } });
	send({ jsonrpc: "2.0", method: "notifications/initialized" });

	return {
		/** The questions the server asked, oldest first. */
		questions,
		async tools() {
			return (await ask("tools/list", {})).result.tools;
		},
		/** One tool call: `{ isError, text, json }`, `json` being the parsed text or undefined. */
		async call(tool, params = {}) {
			const answer = await ask("tools/call", { name: tool, arguments: params });
			if (answer.error !== undefined) return { isError: true, text: JSON.stringify(answer.error), json: undefined };
			const text = answer.result.content.map((part) => part.text ?? "").join("\n");
			let json;
			try {
				json = JSON.parse(text);
			} catch {}
			return { isError: answer.result.isError === true, text, json };
		},
		close: () => server.kill(),
	};
}

/** The directories one org's sessions use: its own config, owner key, working directory and attach root. */
export function orgEnv(world, name) {
	const dir = join(world, name);
	return {
		cwd: join(dir, "cwd"),
		env: {
			RINE_CONFIG_DIR: join(dir, "cfg"),
			RINE_OWNER_DIR: join(dir, "owner"),
			RINE_ATTACH_ROOTS: join(world, "files"),
		},
	};
}

/** Polls `read()` until it returns something other than undefined, for at most `seconds`. */
export async function until(read, seconds = 30) {
	for (let waited = 0; waited <= seconds; waited++) {
		const value = await read();
		if (value !== undefined) return value;
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	return undefined;
}
