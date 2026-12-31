"""Starts one command line of CLI-Anything for Nabih:

    python -I -B -X utf8 run.py <module> <function> <name shown> [arguments]

NABIH_WHERE (JSON, name -> path) says where Windows put the programs: most of the command lines look only in PATH.
"""
import importlib
import json
import os
import shutil
import sys

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
for extra in reversed([p for p in os.environ.pop("NABIH_PATHS", "").split(os.pathsep) if p]):
    sys.path.insert(1, extra)

where = json.loads(os.environ.pop("NABIH_WHERE", "") or "{}")
if where:
    folders = list(dict.fromkeys(os.path.dirname(p) for p in where.values()))
    os.environ["PATH"] = os.pathsep.join([os.environ.get("PATH", ""), *folders])
    look = shutil.which

    def which(cmd, mode=os.F_OK | os.X_OK, path=None):
        return where.get(cmd) or look(cmd, mode, path)

    shutil.which = which

module, function, name = sys.argv[1:4]
sys.argv = [name, *sys.argv[4:]]
getattr(importlib.import_module(module), function)()
