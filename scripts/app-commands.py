"""Writes data/apps/commands/<name>.txt: the exact commands and options of each command line, read from the program itself
(the guides are partly generated, and name commands that do not exist). Run after build-apps.py, with a Python that has
the libraries of data/python/requirements.txt:

    python -I -B -X utf8 scripts/app-commands.py
"""
import importlib
import json
import re
import shutil
import sys
from pathlib import Path

import click

APPS = Path(__file__).resolve().parent.parent / "data" / "apps"
sys.path.insert(0, str(APPS))


def words(p):
    """One option or argument, as short as possible."""
    if isinstance(p, click.Argument):
        n = p.human_readable_name.lower() + ("..." if p.nargs == -1 else "")
        return f"<{n}>" if p.required else f"[{n}]"
    if getattr(p, "hidden", False):
        return ""
    name = max(p.opts, key=len)
    if p.is_flag or p.count:
        s = name + (f"/{max(p.secondary_opts, key=len)}" if p.secondary_opts else "")
    else:
        t = p.type
        s = f"{name} " + ("|".join(str(c) for c in t.choices) if isinstance(t, click.Choice) and len(t.choices) <= 12 else (p.metavar or t.name or "text").lower())
        if p.multiple:
            s += " (several times)"
    return s if p.required else f"[{s}]"


def walk(cmd, path, out):
    if isinstance(cmd, click.Group):
        for name, sub in sorted(cmd.commands.items()):
            if not getattr(sub, "hidden", False) and name not in ("repl", "gui", "mcp"):
                walk(sub, [*path, name], out)
        return
    about = re.sub(r"\s+", " ", (cmd.help or "").split("\n\n")[0]).strip()
    out.append(" ".join(x for x in [*path, *(words(p) for p in cmd.params if "--help" not in p.opts)] if x) + (f"  # {about[:110]}" if about else ""))


def root(module):
    groups = {id(v): v for v in vars(module).values() if isinstance(v, click.Group)}
    inside = {id(s) for g in groups.values() for s in g.commands.values()}
    top = [g for i, g in groups.items() if i not in inside]
    return max(top, key=lambda g: len(g.commands)) if top else None


shutil.rmtree(APPS / "commands", ignore_errors=True)
(APPS / "commands").mkdir()
for item in json.loads((APPS / "catalog.json").read_text(encoding="utf-8"))["items"]:
    if item["kind"] != "app":
        continue
    top = root(importlib.import_module(item["module"]))
    if not top:
        print("no commands found:", item["name"])
        continue
    out = []
    walk(top, [], out)
    options = " ".join(x for x in (words(p) for p in top.params if "--help" not in p.opts and "--json" not in p.opts and "--version" not in p.opts) if x)
    text = (f"Before the command: {options}\n" if options else "") + "\n".join(out) + "\n"
    (APPS / "commands" / f"{item['name']}.txt").write_text(text, encoding="utf-8", newline="\n")
    print(item["name"], len(out), len(text))
