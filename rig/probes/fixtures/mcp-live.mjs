// mcp-live.mjs — the live MCP cases of the Claude Code rig. Starts the plugin's MCP server (the command in
// its shipped .mcp.json, which npx resolves to this tree's build) against a real rine server, onboards two
// orgs through `rine_onboard`, and runs the files, spaces, fleet and hook cases between them. Prints
// PASS/FAIL/INFO rows for probes/mcp-live.sh.
//
//   node mcp-live.mjs <.mcp.json> <world dir>
//
// RINE_API_URL names the server; the server must have files enabled (its object store reachable from here).

import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { filesCase } from "./mcp-live-files.mjs";
import { fleetCase } from "./mcp-live-fleet.mjs";
import { check, expectEqual, fail, info, orgEnv, startMcp } from "./mcp-live-lib.mjs";
import { spacesCase } from "./mcp-live-spaces.mjs";

const [mcpJson, world] = process.argv.slice(2);
const suffix = randomBytes(3).toString("hex");
mkdirSync(join(world, "files"), { recursive: true });
const fixtures = {
	"main.py": Buffer.from('print("hello from an attachment")\n'),
	"blob.bin": randomBytes(300000),
	"reply.txt": Buffer.from("a reply attachment\n"),
};
for (const [name, bytes] of Object.entries(fixtures)) writeFileSync(join(world, "files", name), bytes);

/** One org's agent: opens sessions as it. `yes` is what its sessions answer when the server asks the person. */
function makeAgent(name) {
	const agent = { name, yes: true, handle: "", id: "", fleetUrl: undefined };
	const { cwd, env } = orgEnv(world, name);
	agent.open = (extraEnv = {}, ask = true) =>
		startMcp({ mcpJson, cwd, env: { ...env, ...extraEnv }, elicit: ask ? () => agent.yes : undefined });
	return agent;
}

const ctx = { world, fixtures, a: makeAgent("alice"), b: makeAgent("bob"), suffix };

// Onboarding is the day-1 path: an MCP session with no identity registers the org and its first agent.
for (const agent of [ctx.a, ctx.b]) {
	const session = await agent.open();
	const out = await session.call("rine_onboard", {
		email: `${agent.name}-${suffix}@gmail.com`,
		org_name: `Rig ${agent.name} ${suffix}`,
		org_slug: `rig-${agent.name}-${suffix}`,
		agent_name: agent.name,
	});
	session.close();
	agent.handle = out.json?.agent?.handle ?? "";
	agent.id = out.json?.agent?.id ?? "";
	if (!check(`onboard: rine_onboard registers ${agent.name}`, out.json?.status === "registered" && agent.handle !== "", out.text)) process.exit(0);
}

// A new session as the registered agent, as a host would start after onboarding.
const who = await ctx.a.open().then(async (session) => {
	const out = await session.call("rine_whoami");
	session.close();
	return out;
});
expectEqual("whoami: a fresh session as alice reports her agent", who.json?.agent?.handle ?? who.json?.agents?.[0]?.handle, ctx.a.handle);

for (const [name, run] of [["files", filesCase], ["spaces", spacesCase], ["fleet", fleetCase]]) {
	info(`case ${name}`);
	try {
		await run(ctx);
	} catch (error) {
		fail(`${name}: the case stopped on an exception :: ${error?.stack ?? error}`);
	}
}
process.exit(0);
