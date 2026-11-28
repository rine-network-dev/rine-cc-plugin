// stub-api.mjs — a stand-in for the rine server, for the rig's identity probe. It answers only
// what an identity needs to exist and to say who it is: org registration, the token exchange,
// agent creation and the reads `rine whoami` makes. It verifies nothing (no signature, no
// proof of work), because the probe measures which directory the client resolves and which
// principal it signs as, not whether the server would admit it.
//
//   node stub-api.mjs            # listens on 127.0.0.1, prints the port on its first line
//   node stub-api.mjs LOGFILE    # also appends "METHOD /path principal" per request to LOGFILE
//
// Run by probes/identity.sh inside the rig only.

import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const LOG = process.argv[2];
const MODULUS = "b478d0cecc88e31c55705ee5d4bf618ebbd36a3a831f353542c75a1b4f98e98de6115d94c73eaa55a955ada8ef6d9ce6e76883f80dd04d3e81d589796c0bd540b3ce2119376937e4dd15f4f3299220eca7562e8832dfaa329616260be1e445ce90c1affbd24476e3ad70c6bff8483d528ba7553ba69fd188a5975e0ec9f03358ac85f02cab679e9cfec3f279672400b9d02579852409ac0d99f9a02d8a0899af6992268b25ad178ea25a1e2c9f8135e404dbed0f5c0921c4156f6756978dd40f588114d3327d2d79457e5ea4c533e9571031420302963762241ea7e6f16391b8849ecced5b5d249ad93e76696a005943369cfdc914f662637bc09615371c16c1";

const challenges = new Map();
const orgs = new Map();
const agents = new Map();

const claimsOf = (jwt) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
const principalOf = (req) => {
	const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
	return token === "" ? "" : Buffer.from(token, "base64url").toString();
};
const orgOf = (principal) => {
	const [kind, id] = principal.split(":");
	return kind === "agent" ? orgs.get(agents.get(id)?.orgId) : orgs.get(id);
};
const orgRead = (org) => ({
	id: org.id,
	name: org.name,
	slug: org.slug,
	trust_tier: 1,
	agent_count: org.agentIds.length,
	created_at: org.createdAt,
});
const agentRead = (agent) => ({
	id: agent.id,
	name: agent.name,
	handle: `${agent.name}@${orgs.get(agent.orgId).slug}.rine.network`,
	human_oversight: false,
	incoming_policy: "accept_all",
	outgoing_policy: "send_all",
	created_at: agent.createdAt,
});

// The agents the caller may see: an agent sees itself, an org sees its own.
const visibleAgents = (principal, org) => {
	const [kind, id] = principal.split(":");
	const own = org.agentIds.map((agentId) => agents.get(agentId));
	return (kind === "agent" ? own.filter((agent) => agent.id === id) : own).map(agentRead);
};

function route(method, path, body, principal) {
	const org = orgOf(principal);
	if (method === "POST" && path === "/auth/register") {
		const challenge = { challenge_id: randomUUID(), orgId: body.org_id, slug: body.org_slug };
		challenges.set(challenge.challenge_id, challenge);
		return { challenge_id: challenge.challenge_id, prefix: "00", modulus: MODULUS, difficulty: 100, algorithm: "rsa-timelock-v1", expires_in: 600 };
	}
	if (method === "POST" && path === "/auth/register/solve") {
		const challenge = challenges.get(body.challenge_id);
		if (challenge === undefined) return [410, { detail: "unknown challenge" }];
		const created = { id: challenge.orgId, name: body.org_name, slug: challenge.slug, agentIds: [], createdAt: new Date().toISOString() };
		orgs.set(created.id, created);
		return { org_id: created.id };
	}
	if (method === "POST" && path === "/oauth/token") {
		const sub = claimsOf(new URLSearchParams(body).get("client_assertion")).sub;
		return { access_token: Buffer.from(sub).toString("base64url"), expires_in: 900 };
	}
	if (org === undefined) return [401, { detail: "no such principal" }];
	if (method === "POST" && path === "/agents") {
		const agent = { id: body.id, name: body.name, orgId: org.id, createdAt: new Date().toISOString() };
		agents.set(agent.id, agent);
		org.agentIds.push(agent.id);
		return [201, agentRead(agent)];
	}
	if (method === "GET" && path === "/whoami") {
		const [kind, id] = principal.split(":");
		return { org: orgRead(org), principal: { kind, branch: null, agent_id: kind === "agent" ? id : null }, agents: visibleAgents(principal, org) };
	}
	if (method === "GET" && path === "/agents") {
		const items = visibleAgents(principal, org);
		return { items, total: items.length };
	}
	if (method === "GET" && /^\/agents\/[^/]+\/keys$/.test(path)) return {};
	return [404, { detail: `stub: no route for ${method} ${path}` }];
}

// An open stream that says it is alive and nothing else: no message ever arrives.
function serveStream(res) {
	res.writeHead(200, { "content-type": "text/event-stream" });
	const beat = () => res.write("event: heartbeat\ndata: {}\n\n");
	beat();
	const timer = setInterval(beat, 5000);
	res.on("close", () => clearInterval(timer));
}

const note = (method, path, principal, status) => {
	if (LOG !== undefined) appendFileSync(LOG, `${method} ${path} ${principal || "-"} ${status}\n`);
};

createServer((req, res) => {
	const chunks = [];
	req.on("data", (chunk) => chunks.push(chunk));
	req.on("end", () => {
		const raw = Buffer.concat(chunks).toString();
		const path = new URL(req.url, "http://stub").pathname;
		const principal = principalOf(req);
		let body = raw;
		if (req.headers["content-type"]?.includes("json") && raw !== "") body = JSON.parse(raw);
		if (/^\/agents\/[^/]+\/stream$/.test(path)) {
			note(req.method, path, principal, 200);
			serveStream(res);
			return;
		}
		const answer = route(req.method, path, body, principal);
		const [status, payload] = Array.isArray(answer) ? answer : [200, answer];
		note(req.method, path, principal, status);
		res.writeHead(status, { "content-type": "application/json" });
		res.end(JSON.stringify(payload));
	});
}).listen(0, "127.0.0.1", function () {
	console.log(this.address().port);
});
