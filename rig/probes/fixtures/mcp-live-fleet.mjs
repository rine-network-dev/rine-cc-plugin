// mcp-live-fleet.mjs — the host confirm of rine_fleet_connect and the webhook hook tools, through the plugin's
// MCP server. A fleet that is not the rine fleet receives a key to the org's branch, so the server asks the
// person first; a decline must stop before anything is sealed or sent.

import { check, expectEqual } from "./mcp-live-lib.mjs";

const ROGUE_FLEET = "https://fleet.rig-host.invalid:8443";

export async function fleetCase({ a, suffix }) {
	a.yes = false;
	const session = await a.open({ RINE_FLEET_URL: ROGUE_FLEET });
	const tool = (await session.tools()).find((entry) => entry.name === "rine_fleet_connect");
	check("fleet: rine_fleet_connect carries the requires-user-interaction marker", tool?._meta?.["anthropic/requiresUserInteraction"] === true);
	const declined = await session.call("rine_fleet_connect", {});
	check("fleet: a declined connect to a host that is not the rine fleet stops", declined.isError && declined.text.includes("Not connected") && declined.text.includes("Nothing was sealed or sent"), declined.text);
	check("fleet: the question names the host the key would go to", session.questions.length === 1 && session.questions[0].includes("fleet.rig-host.invalid:8443"), session.questions.join(" | "));
	session.close();

	// Webhook hooks: create, list and delete are one agent's round trip.
	const hooks = await a.open();
	const name = `rig-${suffix}`;
	const created = await hooks.call("rine_hook_create", { name });
	check("hooks: rine_hook_create makes a hook", !created.isError, created.text);
	const listed = await hooks.call("rine_hook_list");
	check("hooks: rine_hook_list shows it", listed.text.includes(name), listed.text);
	const deleted = await hooks.call("rine_hook_delete", { name });
	check("hooks: rine_hook_delete removes it", !deleted.isError, deleted.text);
	expectEqual("hooks: the list no longer shows it", (await hooks.call("rine_hook_list")).text.includes(name), false);
	hooks.close();
}
