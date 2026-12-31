"""Builds data/apps: what "nabih" in cmd can control. Run by hand when the sources change, never by Nabih:

    python -I scripts/build-apps.py <CLI-Anything> <awesome-agent-native-services> <goose>

Sources (read at the commits written in data/apps/SOURCES.txt):
  HKUDS/CLI-Anything (Apache-2.0)            command lines written for programs such as LibreOffice, GIMP or Blender
  haoruilee/awesome-agent-native-services (CC0-1.0)   online services that an agent can use
  aaif-goose/goose (Apache-2.0)              the list of MCP servers of its documentation
Nothing is downloaded, and the hub of CLI-Anything (which sends statistics and runs install commands) is not used.
"""
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

CLI, SERVICES, GOOSE = (Path(p).resolve() for p in sys.argv[1:4])
OUT = Path(__file__).resolve().parent.parent / "data" / "apps"

# Not for Windows, or useless here: macOS only (iterm2, safari, nslogger, quietshrink), Linux servers (eth2-quickstart),
# a browser through another program (Nabih has its own), the keys of other assistants (cc-switch), a screen recorder for Linux
# (macrocli: Nabih has control_windows), a package that is not complete by itself (mubu), and those that need big libraries of their own.
LEFT_OUT = {"iterm2", "safari", "nslogger", "quietshrink", "eth2-quickstart", "browser", "cc-switch", "macrocli", "sketch",
            "unimol_tools", "cloudanalyzer", "videocaptioner", "web-yu-pri", "exa", "ueatelier", "ve-twini", "mubu"}
# Written to get past the protections of websites.
NEVER = {"cloakbrowser", "stealth-browser-mcp", "camofox"}

PF, PF86, LOCAL, APPDATA = "%ProgramFiles%", "%ProgramFiles(x86)%", "%LOCALAPPDATA%", "%APPDATA%"
MELT = [f"{PF}/Shotcut/melt.exe", f"{LOCAL}/Programs/Shotcut/melt.exe", f"{PF}/kdenlive/bin/melt.exe", f"{LOCAL}/Programs/kdenlive/bin/melt.exe"]
FF = lambda x: [f"{PF}/ffmpeg/bin/{x}.exe", f"C:/ffmpeg/bin/{x}.exe", f"{LOCAL}/Microsoft/WinGet/Links/{x}.exe", f"{PF}/Shotcut/{x}.exe", f"{LOCAL}/Programs/Shotcut/{x}.exe", f"{PF}/kdenlive/bin/{x}.exe"]
# name of the program -> where Windows puts it (the first that exists; * = any version, the newest first)
WHERE = {
    "soffice": [f"{PF}/LibreOffice/program/soffice.exe", f"{PF86}/LibreOffice/program/soffice.exe"],
    "libreoffice": [f"{PF}/LibreOffice/program/soffice.exe", f"{PF86}/LibreOffice/program/soffice.exe"],
    "gimp": [f"{PF}/GIMP 3*/bin/gimp-console*.exe", f"{LOCAL}/Programs/GIMP 3*/bin/gimp-console*.exe", f"{PF}/GIMP 2/bin/gimp-console*.exe", f"{LOCAL}/Programs/GIMP 2/bin/gimp-console*.exe"],
    "inkscape": [f"{PF}/Inkscape/bin/inkscape.com", f"{PF}/Inkscape/bin/inkscape.exe", f"{LOCAL}/Programs/Inkscape/bin/inkscape.com"],
    "blender": [f"{PF}/Blender Foundation/Blender*/blender.exe", f"{PF86}/Steam/steamapps/common/Blender/blender.exe"],
    "sox": [f"{PF86}/sox-*/sox.exe", f"{PF}/sox-*/sox.exe"],
    "melt": MELT, "ffmpeg": FF("ffmpeg"), "ffprobe": FF("ffprobe"),
    "drawio": [f"{PF}/draw.io/draw.io.exe", f"{LOCAL}/Programs/draw.io/draw.io.exe"],
    "draw.io": [f"{PF}/draw.io/draw.io.exe", f"{LOCAL}/Programs/draw.io/draw.io.exe"],
    "calibredb": [f"{PF}/Calibre2/calibredb.exe"], "ebook-convert": [f"{PF}/Calibre2/ebook-convert.exe"], "ebook-meta": [f"{PF}/Calibre2/ebook-meta.exe"],
    "krita": [f"{PF}/Krita*/bin/krita.com", f"{PF}/Krita*/bin/krita.exe"],
    "freecadcmd": [f"{PF}/FreeCAD*/bin/freecadcmd.exe", f"{LOCAL}/Programs/FreeCAD*/bin/freecadcmd.exe"],
    "FreeCADCmd": [f"{PF}/FreeCAD*/bin/freecadcmd.exe", f"{LOCAL}/Programs/FreeCAD*/bin/freecadcmd.exe"],
    "mscore": [f"{PF}/MuseScore 4/bin/MuseScore4.exe", f"{PF}/MuseScore 3/bin/MuseScore3.exe"],
    "obs": [f"{PF}/obs-studio/bin/64bit/obs64.exe"],
    "CloudCompare": [f"{PF}/CloudCompare/CloudCompare.exe"], "cloudcompare": [f"{PF}/CloudCompare/CloudCompare.exe"],
    "godot": [f"{LOCAL}/Microsoft/WinGet/Links/godot.exe", f"{PF}/Godot/Godot*.exe", f"{PF86}/Steam/steamapps/common/Godot Engine/godot*.exe"],
    "qgis_process": [f"{PF}/QGIS*/bin/qgis_process-qgis*.bat", "C:/OSGeo4W/bin/qgis_process-qgis*.bat"],
    "zotero": [f"{PF}/Zotero/zotero.exe", f"{PF86}/Zotero/zotero.exe"],
    "obsidian": [f"{LOCAL}/Programs/Obsidian/Obsidian.exe", f"{LOCAL}/Obsidian/Obsidian.exe", f"{PF}/Obsidian/Obsidian.exe"],
    "siyuan": [f"{LOCAL}/Programs/SiYuan/SiYuan.exe", f"{PF}/SiYuan/SiYuan.exe"],
    "renderdoc": [f"{PF}/RenderDoc/qrenderdoc.exe"],
    "rekordbox": [f"{PF}/rekordbox/rekordbox */rekordbox.exe"],
    "joplin": [f"{APPDATA}/npm/joplin.cmd"], "pm2": [f"{APPDATA}/npm/pm2.cmd"], "tigris": [f"{APPDATA}/npm/tigris.cmd"],
}
# app -> the program it needs on the computer (all of one group must be there), and how to get it
EXE = {
    "libreoffice": ["soffice"], "gimp": ["gimp"], "inkscape": ["inkscape"], "blender": ["blender"], "audacity": ["sox"],
    "kdenlive": ["melt"], "shotcut": ["melt"], "openscreen": ["ffmpeg"], "drawio": ["drawio"], "calibre": ["ebook-convert"],
    "krita": ["krita"], "freecad": ["freecadcmd"], "musescore": ["mscore"], "obs-studio": ["obs"], "cloudcompare": ["CloudCompare"],
    "godot": ["godot"], "qgis": ["qgis_process"], "zotero": ["zotero"], "obsidian": ["obsidian"], "siyuan": ["siyuan"],
    "renderdoc": ["renderdoc"], "rekordbox": ["rekordbox"], "joplin": ["joplin"], "pm2": ["pm2"], "tigris": ["tigris"], "ollama": ["ollama"], "intelwatch": ["npx"],
    "notebooklm": ["notebooklm"], "dify-workflow": ["dify-workflow"],
}
WINGET = {
    "libreoffice": "TheDocumentFoundation.LibreOffice", "gimp": "GIMP.GIMP.3", "inkscape": "Inkscape.Inkscape", "blender": "BlenderFoundation.Blender",
    "audacity": "ChrisBagwell.SoX", "kdenlive": "KDE.Kdenlive", "shotcut": "Meltytech.Shotcut", "openscreen": "Gyan.FFmpeg", "drawio": "JGraph.Draw",
    "calibre": "calibre.calibre", "krita": "KDE.Krita", "freecad": "FreeCAD.FreeCAD", "musescore": "Musescore.Musescore", "obs-studio": "OBSProject.OBSStudio",
    "cloudcompare": "CloudCompare.CloudCompare", "godot": "GodotEngine.GodotEngine", "qgis": "OSGeo.QGIS", "zotero": "DigitalScholar.Zotero",
    "obsidian": "Obsidian.Obsidian", "siyuan": "B3log.SiYuan", "renderdoc": "BaldurKarlsson.RenderDoc", "lldb": "LLVM.LLVM", "ollama": "Ollama.Ollama",
}
# The key of the service: read from this variable by the command line. The user gives it with /key; the model never sees it.
KEYS = {
    "anygen": "ANYGEN_API_KEY", "mailchimp": "MAILCHIMP_API_KEY", "novita": "NOVITA_API_KEY", "minimax": "MINIMAX_API_KEY", "rms": "RMS_API_TOKEN",
    "firefly-iii": "FIREFLY_III_PAT", "n8n": "N8N_API_KEY", "obsidian": "OBSIDIAN_API_KEY", "siyuan": "SIYUAN_TOKEN", "jumpserver": "JUMPSERVER_PASSWORD",
    "wiremock": "WIREMOCK_PASSWORD", "adguardhome": "AGH_PASSWORD",
}
# Its own Python, for the programs whose library only works there.
PYTHON = {"qgis": [f"{PF}/QGIS*/bin/python-qgis*.bat", "C:/OSGeo4W/bin/python-qgis*.bat"]}
# Words of the user in French and Arabic, and words the descriptions do not have.
WORDS = {
    "libreoffice": "word excel odt ods odp docx xlsx pptx writer calc impress convertir تحويل وثيقة جدول", "gimp": "photo image retouch retouche picture صورة صور تعديل", "inkscape": "vector logo svg vectoriel شعار",
    "blender": "3d model render modèle rendu مجسم ثلاثي", "audacity": "audio sound mp3 wav son musique صوت مقطع", "kdenlive": "video montage vidéo فيديو مونتاج", "shotcut": "video montage vidéo فيديو مونتاج",
    "openscreen": "video screen recording vidéo écran تسجيل الشاشة", "drawio": "diagram flowchart organigram diagramme schéma organigramme مخطط هيكل", "calibre": "ebook epub mobi kindle livre book كتاب كتب",
    "krita": "paint drawing dessin peinture رسم", "freecad": "cad 3d plan part pièce تصميم", "musescore": "music score sheet partition musique نوتة موسيقى", "obs-studio": "stream recording scene diffusion بث تسجيل",
    "qgis": "map gis carte cartographie خريطة خرائط", "zotero": "bibliography citation references bibliographie مراجع", "obsidian": "notes vault ملاحظات", "joplin": "notes todo ملاحظات مهام", "siyuan": "notes ملاحظات",
    "mermaid": "diagram flowchart diagramme schéma مخطط", "zoom": "meeting réunion اجتماع", "mailchimp": "newsletter email campaign campagne بريد حملة", "n8n": "workflow automation automatisation أتمتة",
    "ollama": "local model modèle نموذج", "comfyui": "generate image ai توليد صورة", "3mf": "3d print impression stl طباعة", "firefly-iii": "money budget accounting comptes ميزانية حسابات", "notebooklm": "sources podcast",
}


def commit(d):
    return subprocess.run(["git", "-C", str(d), "log", "-1", "--format=%H"], capture_output=True, text=True, check=True).stdout.strip()


def text(p):
    return Path(p).read_text(encoding="utf-8", errors="replace")


def short(s, n=300):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s if len(s) <= n else s[: n - 1].rsplit(" ", 1)[0] + "…"


def clean_guide(s):
    """The guide without its installation part: Nabih brings the command line with it."""
    s = re.sub(r"\n#{2,3} (Installation|Install|Prerequisites)\b.*?(?=\n#{1,3} |\Z)", "\n", s, flags=re.S)
    return re.sub(r"\n{3,}", "\n\n", s).strip() + "\n"


def programs():
    registry = {x["name"]: x for x in json.loads(text(CLI / "registry.json"))["clis"]}
    folder = {}
    for x in registry.values():
        m = re.search(r"subdirectory=([^\s\"']+)", x.get("install_cmd") or "")
        if m:
            folder[m.group(1).split("/")[0]] = x["name"]
    folder.setdefault("zotero", "zotero")
    out = []
    for h in sorted(CLI.glob("*/agent-harness"), key=lambda p: p.parent.name.lower()):
        name = folder.get(h.parent.name, h.parent.name.lower())
        x = registry.get(name) or ({"name": "rekordbox", "display_name": "rekordbox", "category": "music", "description": "Browse and prepare the library and playlists of rekordbox (DJ software)"} if name == "rekordbox" else None)
        if not x or name in LEFT_OUT:
            continue
        setup = "".join(text(h / f) for f in ("setup.py", "pyproject.toml") if (h / f).exists())
        m = re.search(r"cli_anything\.([\w.]+):(\w+)", setup)
        pkg = m.group(1).split(".")[0]
        src = h / "cli_anything" / pkg
        shutil.copytree(src, OUT / "cli_anything" / pkg, ignore=shutil.ignore_patterns("tests", "__pycache__", "*.pyc", "*.md", "skills", ".*", "*.egg-info"))
        guide = next((g for g in (CLI / "skills" / f"cli-anything-{n}" / "SKILL.md" for n in (name, pkg, pkg.replace("_", "-"))) if g.exists()), None) or next(iter(src.glob("skills/SKILL.md")), None)
        if guide:
            (OUT / "guides").mkdir(exist_ok=True)
            (OUT / "guides" / f"{name}.md").write_text(clean_guide(text(guide)), encoding="utf-8", newline="\n")
        e = {"kind": "app", "name": name, "title": x.get("display_name") or name, "what": short(x.get("description")), "category": x.get("category") or "", "module": f"cli_anything.{m.group(1)}", "main": m.group(2)}
        if x.get("requires") and x["requires"] != "None":
            e["needs"] = short(re.sub(r"\((?:apt|brew|pip|npm)[^)]*\)", "", x["requires"]), 160)
        for k, table in (("exe", EXE), ("winget", WINGET), ("key", KEYS), ("python", PYTHON), ("words", WORDS)):
            if name in table:
                e[k] = table[name]
        if name in ("dify-workflow", "intelwatch", "slay_the_spire_ii"):
            e["json"] = False  # no option --json
        if x.get("homepage"):
            e["site"] = x["homepage"]
        out.append(e)
    for x in registry.values():
        if x["name"] in LEFT_OUT or any(e["name"] == x["name"] for e in out):
            continue
        out.append({"kind": "cmd", "name": x["name"], "title": x.get("display_name") or x["name"], "what": short(x["description"]), "category": x.get("category") or "", "needs": short(x.get("requires"), 160), "install": x["install_cmd"], "run": x.get("entry_point") or "", "site": x.get("homepage") or ""})
    for x in json.loads(text(CLI / "public_registry.json"))["clis"]:
        if x["name"] in NEVER:
            continue
        out.append({"kind": "cmd", "name": x["name"], "title": x["display_name"], "what": short(x["description"]), "category": x.get("category") or "", "needs": short(x.get("requires"), 160), "install": x.get("install_cmd") or "", "run": x.get("entry_point") or "", "site": x.get("homepage") or ""})
    return out


def split(command):
    return command.split()


def servers():
    """The MCP servers of goose's documentation: a program started with npx or uvx, or an address."""
    out = []
    for x in json.loads(text(GOOSE / "documentation/static/servers.json")):
        if x.get("is_builtin") or not (x.get("command") or x.get("url")) or x["id"] in ("goose-docs", "playwright", "selenium-mcp", "fetch"):
            continue
        e = {"kind": "mcp", "name": re.sub(r"-mcp(-app)?$", "", x["id"]).lower(), "title": x["name"], "what": short(re.sub(r"\bgoose\b", "Nabih", x["description"])), "category": "mcp", "site": x.get("link") or ""}
        c = split(x.get("command") or "")
        # A program that only passes the messages on to an address: Nabih speaks to the address itself.
        remote = next((a for a in c if a.startswith("http")), None) if "mcp-remote" in c else None
        if x.get("url") or remote:
            e["mcp"] = {"url": x.get("url") or remote}
            if any(h["name"].lower() == "authorization" for h in x.get("headers") or []):
                e["key"] = "Authorization"
        else:
            e["mcp"] = {"command": c[0], "args": c[1:]}
            env = x.get("environmentVariables") or []
            secret = [v for v in env if re.search(r"KEY|TOKEN|SECRET|PASSWORD|CONNECTION|_URL", v["name"])]
            if secret:
                e["key"] = secret[0]["name"]
            rest = [v["name"] for v in env if v is not (secret or [None])[0] and v.get("required")]
            if rest:
                e["env"] = rest
        out.append(e)
    return out


def services(taken):
    out = []
    for s in json.loads(text(SERVICES / "catalog.json"))["services"]:
        if s["lifecycle_status"] == "offline" or s["slug"] in NEVER:
            continue
        page = text(SERVICES / s["source_path"])
        about = re.search(r"\n## What It Does\s*\n+(.+?)\n\n", page, re.S)
        e = {"kind": "service", "name": s["slug"] if s["slug"] not in taken else f"{s['slug']}-service", "title": s["name"], "what": short((s["tagline"].rstrip(".") + ". " if s.get("tagline") else "") + re.sub(r"[*`]|\[([^\]]+)\]\([^)]+\)", lambda m: m.group(1) or "", about.group(1) if about else ""), 340), "category": s["category"], "site": s["website"]}
        o = s.get("onboarding") or {}
        if o.get("url"):
            e["start"] = o["url"]
        urls = [u.rstrip(".,)`") for u in re.findall(r"https://[\w.\-]+(?::\d+)?/[\w.\-/]*", page)]
        host = re.sub(r"^www\.", "", re.sub(r"^https?://([^/]+).*", r"\1", s["website"])).split(".")
        base = host[-2] if len(host) > 1 else host[0]
        urls = [u for u in urls if re.search(r"/(mcp|sse)/?$", u) and base in u and not re.search(r"github\.com|shields\.io|/docs|docs\.|blog|YOUR|example|staging", u)]
        npx = re.findall(r"(?:^|[`\s])(npx(?: -y| --yes)? @?[\w\-./]*mcp[\w\-./]*(?:@latest)?)(?=[`\s]|$)", page, re.M)
        if urls:
            e["mcp"] = {"url": sorted(set(urls), key=lambda u: (not u.startswith("https://mcp."), len(u)))[0]}
        elif npx and not re.search(r"clawhub|skills|mcp-remote", npx[0]):
            c = npx[0].split()
            e["mcp"] = {"command": "npx", "args": ["-y", *[a for a in c[1:] if a not in ("-y", "--yes")]]}
        if s.get("repository") and s["repository"] != s["website"]:
            e["code"] = s["repository"]
        out.append(e)
    return out


# Common services whose makers have their own MCP server, written here from the makers' documentation (December 2026):
# name, title, what, site, address of the server (None = it needs an application registered with the maker first: a key and
# their web interface instead), hosts of the web interface that may get the key, search words, documentation.
MAKERS = [
    ("notion", "Notion", "Pages and databases of Notion: search, read, create, change, comment", "https://www.notion.com", "https://mcp.notion.com/mcp", ["api.notion.com"], "notes wiki pages databases ملاحظات", "https://developers.notion.com/guides/mcp/get-started-with-mcp"),
    ("linear", "Linear", "Issues, projects and cycles of Linear", "https://linear.app", "https://mcp.linear.app/mcp", ["api.linear.app"], "issues tickets projects", "https://linear.app/docs/mcp"),
    ("atlassian", "Atlassian (Jira, Confluence)", "Jira issues and Confluence pages: search, read, create, change", "https://www.atlassian.com", "https://mcp.atlassian.com/v2/mcp", [], "jira confluence bitbucket tickets wiki projects", "https://developer.atlassian.com/cloud/rovo-mcp/"),
    ("stripe", "Stripe", "Customers, payments, invoices, products and subscriptions of a Stripe account", "https://stripe.com", "https://mcp.stripe.com", ["api.stripe.com"], "payments invoices billing factures paiements فواتير", "https://docs.stripe.com/mcp"),
    ("airtable", "Airtable", "Bases, tables and records of Airtable", "https://airtable.com", "https://mcp.airtable.com/mcp", ["api.airtable.com"], "database tables records", "https://support.airtable.com/docs/using-the-airtable-mcp-server"),
    ("todoist", "Todoist", "Tasks and projects of Todoist", "https://www.todoist.com", "https://ai.todoist.net/mcp", ["api.todoist.com"], "tasks todo list taches مهام", "https://www.todoist.com/help/todoist/todoist-and-ai/connect-todoist-to-an-ai-assistant-xMSzFfHng"),
    ("clickup", "ClickUp", "Tasks, lists and documents of ClickUp", "https://clickup.com", "https://mcp.clickup.com/mcp", ["api.clickup.com"], "tasks projects taches مهام", "https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server"),
    ("monday", "monday.com", "Boards and items of monday.com", "https://monday.com", "https://mcp.monday.com/mcp", ["api.monday.com"], "boards tasks projects", "https://developer.monday.com/api-reference/docs/integrate-with-monday-mcp"),
    ("intercom", "Intercom", "Conversations and contacts of Intercom (a workspace in Europe: https://mcp.eu.intercom.com/mcp)", "https://www.intercom.com", "https://mcp.intercom.com/mcp", ["api.intercom.io"], "support customers conversations", "https://developers.intercom.com/docs/guides/mcp"),
    ("sentry-errors", "Sentry", "Errors and issues found by Sentry in your programs", "https://sentry.io", "https://mcp.sentry.dev/mcp", ["sentry.io"], "errors bugs crashes", "https://mcp.sentry.dev"),
    ("slack", "Slack", "Messages, channels and files of Slack, with a token of an app you make in Slack", "https://slack.com", None, ["slack.com"], "messages channels chat رسائل", "https://docs.slack.dev"),
    ("hubspot", "HubSpot", "Contacts, companies, deals of HubSpot, with an access token of a private app", "https://www.hubspot.com", None, ["api.hubapi.com"], "crm contacts deals clients زبناء", "https://developers.hubspot.com/docs"),
    ("canva", "Canva", "Designs of Canva, with an integration you make in Canva's developer portal", "https://www.canva.com", None, ["api.canva.com"], "design poster picture affiche تصميم", "https://www.canva.dev/docs/connect/"),
    ("google-workspace", "Google Workspace", "Gmail, Drive, Calendar, Docs and Sheets. Without a Google Cloud project of your own: open them with browser_open, where you are signed in", "https://workspace.google.com", None, [], "gmail email drive calendar docs sheets agenda بريد", "https://developers.google.com/workspace/guides/configure-mcp-servers"),
]


def makers():
    out = []
    for name, title, what, site, url, hosts, words, doc in MAKERS:
        e = {"kind": "mcp" if url else "service", "name": name, "title": title, "what": what, "category": "maker", "site": site, "words": words, "start": doc}
        if url:
            e["mcp"] = {"url": url}
        if hosts:
            e["api"] = hosts
        out.append(e)
    return out


def main():
    shutil.rmtree(OUT / "cli_anything", ignore_errors=True)
    shutil.rmtree(OUT / "guides", ignore_errors=True)
    OUT.mkdir(parents=True, exist_ok=True)
    items = programs()
    names = {e["name"] for e in items}
    mcp = [e if e["name"] not in names else {**e, "name": f"{e['name']}-mcp"} for e in servers()]
    names |= {e["name"] for e in mcp}
    first = makers()
    taken = {e["name"] for e in first}
    names |= taken
    for e in mcp:
        if e["name"] == "github":
            e["api"] = ["api.github.com"]
    items += first + [e for e in mcp if e["name"] not in taken] + services(names)
    assert len({e["name"] for e in items}) == len(items), "two entries with one name"
    (OUT / "catalog.json").write_text(json.dumps({"where": WHERE, "items": items}, ensure_ascii=False, indent=0) + "\n", encoding="utf-8", newline="\n")
    shutil.copy(CLI / "LICENSE", OUT / "LICENSE-Apache-2.0.txt")
    (OUT / "SOURCES.txt").write_text(f"""What is in this folder and where it comes from
================================================

cli_anything/, guides/ and the programs of catalog.json
  CLI-Anything, HKUDS and its contributors, https://github.com/HKUDS/CLI-Anything
  Commit {commit(CLI)}
  Apache License 2.0 (LICENSE-Apache-2.0.txt)
  Changed by Nabih: the tests, readme files and setup files are not here; the packages that do not work on Windows, or need
  large libraries of their own, are not here; the installation part of each guide is taken out. The code is as it was published.
  Its hub ("cli-hub") is not used: Nabih sends no statistics.

The online services of catalog.json
  Awesome Agent-Native Services, https://github.com/haoruilee/awesome-agent-native-services
  Commit {commit(SERVICES)}
  CC0 1.0 (public domain)

The MCP servers of catalog.json
  goose, Agentic AI Foundation, https://github.com/aaif-goose/goose (documentation/static/servers.json)
  Commit {commit(GOOSE)}
  Apache License 2.0 (LICENSE-Apache-2.0.txt)

commands/ is written by scripts/app-commands.py from the programs themselves. run.py and pc.ps1: see the head of each file.
""", encoding="utf-8", newline="\n")
    count = {}
    for e in items:
        count[e["kind"]] = count.get(e["kind"], 0) + 1
    print(count, "with an MCP address or program:", sum("mcp" in e for e in items))


main()
