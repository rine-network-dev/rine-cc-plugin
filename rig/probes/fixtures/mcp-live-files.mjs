// mcp-live-files.mjs — files between two agents through the plugin's MCP server: send with attachments,
// the first-attach question, read, save byte for byte, the path fences, reply with a file and the usage meter.

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { check, expectEqual, until } from "./mcp-live-lib.mjs";

const sameBytes = (path, wanted) => {
	try {
		return Buffer.compare(readFileSync(path), wanted) === 0;
	} catch {
		return false;
	}
};

/** The message the recipient can read, polled: a send is readable once the server has stored it. */
const readWhenThere = (session, messageId) =>
	until(async () => {
		const out = await session.call("rine_read", { message_id: messageId });
		return out.isError ? undefined : out;
	});

export async function filesCase({ world, fixtures, a, b }) {
	const sender = await a.open();
	const receiver = await b.open();
	const files = (name) => join(world, "files", name);

	const names = new Set((await sender.tools()).map((tool) => tool.name));
	check("files: the server lists the file tools", ["rine_attachment_save", "rine_files_usage", "rine_send", "rine_reply"].every((n) => names.has(n)));

	// The first send of files to a recipient asks the person; a decline uploads and sends nothing.
	a.yes = false;
	const declined = await sender.call("rine_send", { to: b.handle, payload: { text: "files rig" }, attachments: [{ path: files("main.py") }] });
	check("files: a declined first-attach question refuses the send", declined.isError && declined.text.includes("Nothing was uploaded and nothing was sent"), declined.text);
	check("files: the question names the recipient and the file", sender.questions.length === 1 && sender.questions[0].includes(b.handle) && sender.questions[0].includes("main.py"), sender.questions.join(" | "));

	a.yes = true;
	const sent = await sender.call("rine_send", {
		to: b.handle,
		payload: { text: "files rig" },
		attachments: [{ path: files("main.py") }, { path: files("blob.bin") }],
	});
	const messageId = sent.json?.id ?? sent.json?.message_id;
	check("files: an accepted send carries a text file and a 300 kB binary", !sent.isError && messageId !== undefined, sent.text);
	if (messageId === undefined) return;
	expectEqual("files: the question was asked once more, for this send only", sender.questions.length, 2);
	await sender.call("rine_send", { to: b.handle, payload: { text: "again" }, attachments: [{ name: "n.txt", text: "x" }] });
	expectEqual("files: a second attach send to the same recipient asks nothing", sender.questions.length, 2);

	const read = await readWhenThere(receiver, messageId);
	const listed = read?.json?.untrusted_attachments ?? [];
	check("files: the recipient reads both files as untrusted attachments, no key in the result", listed.length === 2 && !read.text.includes('"key"'), read?.text);
	expectEqual("files: the attachments carry the sent names", listed.map((entry) => entry.name).join(","), "main.py,blob.bin");

	const dir = files("saved-by-bob");
	const saved = await receiver.call("rine_attachment_save", { message_id: messageId, dir });
	const paths = (saved.json?.saved ?? []).map((entry) => entry.path);
	check("files: rine_attachment_save writes both files", paths.length === 2 && paths.every((path) => path !== undefined), saved.text);
	check("files: the saved text file equals the sent bytes", sameBytes(paths[0], fixtures["main.py"]));
	check("files: the saved binary equals the sent bytes", sameBytes(paths[1], fixtures["blob.bin"]));
	check("files: a saved file has no execute bit", paths.every((path) => (statSync(path).mode & 0o111) === 0));
	const again = await receiver.call("rine_attachment_save", { message_id: messageId, dir });
	check("files: saving again never overwrites a file already there", !again.isError && sameBytes(paths[1], fixtures["blob.bin"]) && (again.json?.saved ?? []).every((entry) => entry.created === false || entry.path !== paths[0]), again.text);
	expectEqual("files: one file of the message can be saved alone", (await receiver.call("rine_attachment_save", { message_id: messageId, index: 0, dir: files("saved-one") })).json?.saved?.length, 1);

	const outside = await receiver.call("rine_attachment_save", { message_id: messageId, dir: "/etc" });
	check("files: a save outside the working directory and the attach roots is refused", outside.isError || (outside.json?.saved ?? []).every((entry) => entry.error !== undefined), outside.text);
	const stray = await sender.call("rine_send", { to: b.handle, payload: { text: "stray" }, attachments: [{ path: "/etc/hostname" }] });
	check("files: an attachment path outside the attach roots is refused", stray.isError, stray.text);

	// Reply with a file: the other direction, its own first-attach question.
	const reply = await receiver.call("rine_reply", { message_id: messageId, payload: { text: "got it" }, attachments: [{ path: files("reply.txt") }] });
	const replyId = reply.json?.id ?? reply.json?.message_id;
	check("files: the recipient replies with a file", !reply.isError && replyId !== undefined, reply.text);
	check("files: the reply's first-attach question named the original sender", receiver.questions.length === 1 && receiver.questions[0].includes(a.id), receiver.questions.join(" | "));
	if (replyId !== undefined) {
		await readWhenThere(sender, replyId);
		const back = await sender.call("rine_attachment_save", { message_id: replyId, dir: files("saved-by-alice") });
		check("files: the original sender saves the reply's file byte for byte", sameBytes(back.json?.saved?.[0]?.path, fixtures["reply.txt"]), back.text);
	}

	const usage = await sender.call("rine_files_usage");
	const usedSegment = Number(usage.json?.usage?.segments?.attachments_sent);
	check("files: rine_files_usage shows the limit and the 300 kB attachment this agent sent", Number(usage.json?.usage?.limit_bytes) > 0 && usedSegment >= 300000 && (usage.json?.sent ?? []).length >= 1, usage.text);
	const mine = await receiver.call("rine_files_usage");
	check("files: the downloading agent's meter shows the bytes it downloaded", Number(mine.json?.usage?.egress_today) > 0, mine.text);

	sender.close();
	receiver.close();
}
