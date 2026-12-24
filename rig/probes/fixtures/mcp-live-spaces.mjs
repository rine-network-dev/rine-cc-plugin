// mcp-live-spaces.mjs — a closed group's shared space between two orgs through the plugin's MCP server:
// every rine_space_* tool, with put-then-get byte equality read by the other member.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check, expectEqual } from "./mcp-live-lib.mjs";

const V1 = "first version, written by alice\n";
const V2 = "second version, written by bob\n";

export async function spacesCase({ world, fixtures, a, b, suffix }) {
	const alice = await a.open();
	const bob = await b.open();
	const files = (name) => join(world, "files", name);
	const names = new Set((await alice.tools()).map((tool) => tool.name));
	const spaceTools = ["create", "ls", "get", "log", "usage", "put", "rm", "restore", "purge", "prune"].map((verb) => `rine_space_${verb}`);
	check("spaces: the server lists all ten space tools", spaceTools.every((name) => names.has(name)), spaceTools.filter((name) => !names.has(name)).join(","));

	const made = await alice.call("rine_group_create", { name: `rig-space-${suffix}`, enrollment: "closed", visibility: "private" });
	const group = made.json?.id;
	check("spaces: alice creates a closed group", group !== undefined, made.text);
	if (group === undefined) return;
	const invited = await alice.call("rine_group_invite", { group, invitee: b.handle });
	const joined = await bob.call("rine_group_join", { group });
	check("spaces: bob is invited and joins", !invited.isError && !joined.isError, `${invited.text} | ${joined.text}`);
	// The invitee holds its seat once the group has processed the join.
	await new Promise((resolve) => setTimeout(resolve, 2000));

	const created = await alice.call("rine_space_create", { group });
	expectEqual("spaces: an admin creates the space with full history", created.json?.history, "full");

	const v1 = await alice.call("rine_space_put", { group, path: "notes/plan.txt", text: V1, if_version: 0 });
	expectEqual("spaces: a first write is version 1", v1.json?.n, 1);
	const v2 = await bob.call("rine_space_put", { group, path: "notes/plan.txt", text: V2, if_version: 1, note: "bob edits" });
	expectEqual("spaces: the other org writes version 2 on top of it", v2.json?.n, 2);
	const stale = await alice.call("rine_space_put", { group, path: "notes/plan.txt", text: "stale", if_version: 1 });
	check("spaces: a write on a stale if_version is refused", stale.isError && /version/i.test(stale.text), stale.text);
	const both = await alice.call("rine_space_put", { group, path: "x", text: "a", file_path: files("main.py") });
	check("spaces: text and file_path together are refused", both.isError, both.text);
	const fenced = await alice.call("rine_space_put", { group, path: "x", file_path: "/etc/hostname" });
	check("spaces: a file_path outside the attach roots is refused", fenced.isError, fenced.text);

	const binary = await alice.call("rine_space_put", { group, path: "bin/blob.bin", file_path: files("blob.bin") });
	expectEqual("spaces: alice puts a 300 kB binary from a local file", binary.json?.n, 1);

	const text = await alice.call("rine_space_get", { group, path: "notes/plan.txt" });
	expectEqual("spaces: the writer's org reads the current version as text", text.json?.untrusted_space_file?.text, V2);
	const first = await bob.call("rine_space_get", { group, path: "notes/plan.txt", version: 1 });
	expectEqual("spaces: version 1 reads as written by alice", first.json?.untrusted_space_file?.text, V1);
	const blob = await bob.call("rine_space_get", { group, path: "bin/blob.bin", dir: files("space-saved-by-bob") });
	check("spaces: bob gets alice's binary byte for byte (saved, not inlined)", blob.json?.saved?.path !== undefined && Buffer.compare(readFileSync(blob.json.saved.path), fixtures["blob.bin"]) === 0, blob.text);
	const forced = await bob.call("rine_space_get", { group, path: "notes/plan.txt", save: true, dir: files("space-saved-text") });
	check("spaces: save:true saves even a small text file, equal to what was put", forced.json?.saved?.path !== undefined && readFileSync(forced.json.saved.path, "utf8") === V2, forced.text);

	const listing = await alice.call("rine_space_ls", { group });
	const paths = (listing.json?.untrusted_entries ?? []).map((entry) => entry.path);
	check("spaces: ls lists both files", paths.includes("notes/plan.txt") && paths.includes("bin/blob.bin"), listing.text);
	const log = await alice.call("rine_space_log", { group, path: "notes/plan.txt" });
	const versions = log.json?.untrusted_versions ?? [];
	check("spaces: the log lists both versions, each verified", versions.length === 2 && versions.every((v) => v.verification === "verified"), log.text);
	const changes = await alice.call("rine_space_log", { group, limit: 2 });
	check("spaces: log with no path pages the group's changes", !changes.isError && (changes.json?.items ?? changes.json?.changes ?? []).length > 0, changes.text);

	const removed = await alice.call("rine_space_rm", { group, path: "notes/plan.txt", if_version: 2 });
	expectEqual("spaces: rm writes a deletion marker as version 3", removed.json?.n, 3);
	const gone = await bob.call("rine_space_get", { group, path: "notes/plan.txt" });
	check("spaces: a deleted file no longer reads", gone.isError && /deleted/i.test(gone.text), gone.text);
	const restored = await alice.call("rine_space_restore", { group, path: "notes/plan.txt", version: 1 });
	expectEqual("spaces: restore writes version 1 back as version 4", restored.json?.n, 4);
	const back = await bob.call("rine_space_get", { group, path: "notes/plan.txt" });
	expectEqual("spaces: the restored file reads as the first version", back.json?.untrusted_space_file?.text, V1);

	const preview = await alice.call("rine_space_prune", { group, path: "notes/plan.txt", keep: 1 });
	check("spaces: prune without confirm only previews", preview.json?.dry_run === true && Number(preview.json?.versions_pruned) === 0, preview.text);
	await alice.call("rine_space_put", { group, path: "scratch.txt", text: "scratch" });
	const dry = await alice.call("rine_space_purge", { group, path: "scratch.txt" });
	check("spaces: purge without confirm previews one version", dry.json?.dry_run === true && Number(dry.json?.versions_purged) === 1, dry.text);
	const still = await bob.call("rine_space_get", { group, path: "scratch.txt" });
	expectEqual("spaces: the preview erased nothing", still.json?.untrusted_space_file?.text, "scratch");
	const purged = await alice.call("rine_space_purge", { group, path: "scratch.txt", confirm: true });
	check("spaces: purge with confirm erases the file", purged.json?.dry_run === false && Number(purged.json?.versions_purged) === 1, purged.text);
	const erased = await bob.call("rine_space_get", { group, path: "scratch.txt" });
	check("spaces: a purged file no longer reads", erased.isError, erased.text);

	const usage = await alice.call("rine_space_usage", { group });
	check("spaces: usage is split by the two orgs that wrote", Number(usage.json?.total_bytes) > 0 && (usage.json?.by_org ?? []).length === 2, usage.text);

	alice.close();
	bob.close();
}
