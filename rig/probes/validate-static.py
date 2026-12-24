#!/usr/bin/env python3
"""Static checks for validate.sh: argv[1] is the plugin source root (V5/V6/V7 rows);
with argv[2] == "events" it reads `claude plugin validate --json` from stdin (V8 rows)."""
import json, os, re, sys
import yaml


def emit(kind, msg):
    print(f"{kind}\t{msg}")


def check_static(src, plugin):
    # V5 — every shipped JSON manifest parses.
    docs = {}
    for path in (os.path.join(src, ".claude-plugin", "marketplace.json"),
                 os.path.join(plugin, ".claude-plugin", "plugin.json"),
                 os.path.join(plugin, ".mcp.json"),
                 os.path.join(plugin, "hooks", "hooks.json")):
        rel = os.path.relpath(path, src)
        if not os.path.exists(path):
            emit("FAIL", f"V5 missing manifest {rel}"); continue
        try:
            with open(path) as fh:
                docs[rel] = json.load(fh)
            emit("PASS", f"V5 {rel} parses as JSON")
        except Exception as exc:
            emit("FAIL", f"V5 {rel} does not parse: {exc}")

    # V6 — every SKILL.md has parseable YAML frontmatter with name + description.
    skills_dir = os.path.join(plugin, "skills")
    names = sorted(os.listdir(skills_dir)) if os.path.isdir(skills_dir) else []
    if not names:
        emit("FAIL", "V6 no skills directory")
    for name in names:
        md = os.path.join(skills_dir, name, "SKILL.md")
        rel = os.path.relpath(md, src)
        if not os.path.isfile(md):
            emit("FAIL", f"V6 {name}/ has no SKILL.md"); continue
        text = open(md, encoding="utf-8").read()
        if not text.startswith("---"):
            emit("FAIL", f"V6 {rel} has no YAML frontmatter fence"); continue
        body = text.split("---", 2)
        if len(body) < 3:
            emit("FAIL", f"V6 {rel} frontmatter fence is unterminated"); continue
        try:
            fm = yaml.safe_load(body[1])
        except Exception as exc:
            emit("FAIL", f"V6 {rel} frontmatter is not valid YAML: {exc}"); continue
        if not isinstance(fm, dict):
            emit("FAIL", f"V6 {rel} frontmatter is not a mapping"); continue
        missing = [k for k in ("name", "description") if not fm.get(k)]
        if missing:
            emit("FAIL", f"V6 {rel} frontmatter missing {missing}")
        else:
            emit("PASS", f"V6 {rel} frontmatter ok (name={fm['name']})")

    # V7 — the mod layout: a hooks module replaces the old bash hook scripts and monitors.
    hooks_doc = docs.get(os.path.join("plugins", "rine", "hooks", "hooks.json"))
    plugin_doc = docs.get(os.path.join("plugins", "rine", ".claude-plugin", "plugin.json"))
    if hooks_doc is None:
        emit("FAIL", "V7 hooks/hooks.json unavailable")
    elif set(hooks_doc) != {"modules"} or hooks_doc.get("modules") != ["./register.tsx"]:
        emit("FAIL", f"V7 hooks/hooks.json must be exactly {{'modules': ['./register.tsx']}}, got {hooks_doc}")
    else:
        emit("PASS", "V7 hooks/hooks.json lists exactly the module ./register.tsx")
    if plugin_doc is None:
        emit("FAIL", "V7 plugin.json unavailable")
    elif "hooks" in plugin_doc:
        emit("FAIL", "V7 plugin.json still carries a 'hooks' key — the mod owns the hooks now")
    elif not plugin_doc.get("types"):
        emit("FAIL", "V7 plugin.json has no 'types' key naming the mod's type declarations")
    elif not os.path.exists(os.path.join(plugin, plugin_doc["types"])):
        emit("FAIL", f"V7 plugin.json types '{plugin_doc['types']}' does not exist under the plugin dir")
    else:
        emit("PASS", f"V7 plugin.json types '{plugin_doc['types']}' exists and no hooks key is present")
    if os.path.isfile(os.path.join(plugin, "hooks", "register.tsx")):
        emit("PASS", "V7 hooks/register.tsx exists")
    else:
        emit("FAIL", "V7 hooks/register.tsx is missing — hooks.json names a module that is not shipped")
    stale = [d for d in ("monitors", "scripts") if os.path.exists(os.path.join(plugin, d))]
    if stale:
        emit("FAIL", f"V7 the old bash layout survives: {stale} still exist under the plugin dir")
    else:
        emit("PASS", "V7 neither monitors/ nor scripts/ exists under the plugin dir")


# Codex reads these under `interface:` only; a flat file is ignored. Its limits (Codex 0.177.4 source):
# display_name 64, short_description and default_prompt 1,024 characters.
OPENAI_YAML_KEYS = {"interface", "policy"}
OPENAI_INTERFACE_KEYS = {"display_name", "short_description", "default_prompt"}
OPENAI_SHORT_MAX = 1024
# Where the rig mounts the pocket plugin; compose.cc.yml sets CC_POCKET_SRC to the same path.
DEFAULT_POCKET_SRC = "/work/rine-pocket"


def mcp_url(doc):
    """The rine server's url in an MCP manifest, or None when the manifest does not have that shape."""
    try:
        url = doc["mcpServers"]["rine"]["url"]
    except (KeyError, TypeError):
        return None
    return url if isinstance(url, str) else None


def check_pocket(pocket):
    if not os.path.isdir(pocket):
        emit("FAIL", f"P1 rine-pocket tree not found at {pocket} (set CC_POCKET_SRC; the rig mounts it)"); return
    # P1 — rine-pocket carries two manifest layouts (Claude, Agent Plugins); both parse and name one URL.
    docs = {}
    for rel in (".claude-plugin/plugin.json", ".mcp.json", "plugin.json", "mcp.json"):
        try:
            with open(os.path.join(pocket, rel)) as fh:
                docs[rel] = json.load(fh)
        except Exception as exc:
            emit("FAIL", f"P1 rine-pocket/{rel} unreadable: {exc}"); return
    emit("PASS", "P1 rine-pocket manifests all parse as JSON")
    claude_url, root_url = mcp_url(docs[".mcp.json"]), mcp_url(docs["mcp.json"])
    if claude_url is None or root_url is None:
        emit("FAIL", "P1 rine-pocket .mcp.json and mcp.json must each carry mcpServers.rine.url as a string"); return
    emit("PASS" if claude_url == root_url else "FAIL",
         f"P1 rine-pocket MCP urls {'equal' if claude_url == root_url else 'differ'}: {claude_url} vs {root_url}")
    same_version = docs[".claude-plugin/plugin.json"].get("version") == docs["plugin.json"].get("version")
    emit("PASS" if same_version else "FAIL", "P1 rine-pocket manifests carry one version")

    # P2 — openai.yaml keys are exactly the known set (it names no tool).
    try:
        with open(os.path.join(pocket, "skills", "rine", "agents", "openai.yaml")) as fh:
            openai = yaml.safe_load(fh)
        keys = set(openai)
    except Exception as exc:
        emit("FAIL", f"P2 rine-pocket openai.yaml unreadable: {exc}"); return
    emit("PASS" if keys == OPENAI_YAML_KEYS else "FAIL", f"P2 rine-pocket openai.yaml keys {sorted(keys)}")
    face = openai.get("interface") or {}
    emit("PASS" if set(face) == OPENAI_INTERFACE_KEYS else "FAIL", f"P2 rine-pocket openai.yaml interface keys {sorted(face)}")
    short = str(face.get("short_description", ""))
    emit("PASS" if 0 < len(short) <= OPENAI_SHORT_MAX else "FAIL", f"P2 rine-pocket openai.yaml short_description is {len(short)} characters (max {OPENAI_SHORT_MAX})")
    policy = openai.get("policy")
    is_bool = isinstance(policy, dict) and isinstance(policy.get("allow_implicit_invocation"), bool)
    emit("PASS" if is_bool else "FAIL", f"P2 rine-pocket openai.yaml policy.allow_implicit_invocation is {'a bool' if is_bool else 'not a bool'}")

    # P4 — what Codex reads of the two Agent Plugin files: the interface under extensions["com.openai"], and an
    # mcp.json with $schema and a type per server and no `auth` field (any of those missing, Codex lists no server).
    ext = docs["plugin.json"].get("extensions") or {}
    emit("PASS" if isinstance(ext.get("com.openai", {}).get("interface"), dict) and "com.openai.interface" not in ext else "FAIL",
         'P4 rine-pocket plugin.json carries its interface under extensions["com.openai"] only')
    servers = docs["mcp.json"].get("mcpServers") or {}
    shaped = "$schema" in docs["mcp.json"] and bool(servers) and all("type" in v and "auth" not in v for v in servers.values())
    emit("PASS" if shaped else "FAIL", "P4 rine-pocket mcp.json has $schema, a type per server and no auth field")

    # P3 — the listable root manifest has no hooks and no apps (either bars the directory listing).
    barred = sorted({"hooks", "apps"} & set(docs["plugin.json"]))
    emit("FAIL" if barred else "PASS", f"P3 rine-pocket plugin.json {'carries ' + str(barred) if barred else 'has no hooks or apps'}")
    hook_dirs = sorted(os.path.relpath(root, pocket) for root, dirs, _ in os.walk(pocket) if "hooks" in dirs)
    emit("FAIL" if hook_dirs else "PASS", f"P3 rine-pocket tree {'has a hooks/ directory under ' + str(hook_dirs) if hook_dirs else 'has no hooks/ directory'}")


def check_events():
    # V8 — `plugin validate --json` reports the hook events the mod registers in contents[].notes[].
    events = ("session.start session.end prompt.compose turn.start turn.step turn.complete "
              "tool.call command.run ui.render prompt.submit classic.UserPromptSubmit").split()

    def strings(o):
        if isinstance(o, str): yield o
        elif isinstance(o, dict):
            for v in o.values(): yield from strings(v)
        elif isinstance(o, list):
            for v in o: yield from strings(v)

    try:
        doc = json.load(sys.stdin)
    except Exception:
        emit("FAIL", "V8 plugin validate --json did not parse"); return
    text = "\n".join(s for e in doc.get("contents", []) if e.get("type") == "hooks"
                     for s in strings(e.get("notes", [])))
    for ev in events:
        ok = re.search(r"(?<![\w.])" + re.escape(ev) + r"(?![\w])", text)
        emit("PASS" if ok else "FAIL",
             f"V8 plugin validate {'lists' if ok else 'does not list'} hook event {ev}")


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[2] == "events":
        check_events()
    else:
        src = sys.argv[1]
        plugin = os.path.join(src, "plugins", "rine")
        check_static(src, plugin)
        check_pocket(os.environ.get("CC_POCKET_SRC") or DEFAULT_POCKET_SRC)
