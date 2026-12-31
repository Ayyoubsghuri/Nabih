"""Runs a tool of the user: its function run(...) with the arguments given as JSON, or the whole script."""
import asyncio
import importlib.util
import inspect
import json
import runpy
import sys

script, how, libs, folder = sys.argv[1:5]
given = json.load(sys.stdin) or {}
for place in (libs, folder):
    if place:
        sys.path.insert(0, place)
if how == "script":
    sys.argv = [script, *[str(x) for x in given.get("arguments") or []]]
    runpy.run_path(script, run_name="__main__")
else:
    sys.argv = [script]
    spec = importlib.util.spec_from_file_location("my_tool", script)
    tool = importlib.util.module_from_spec(spec)
    sys.modules["my_tool"] = tool
    spec.loader.exec_module(tool)
    answer = tool.run(**given)
    if inspect.isawaitable(answer):
        async def wait():
            return await answer
        answer = asyncio.run(wait())
    if answer is not None:
        if isinstance(answer, (dict, list, tuple)):
            answer = json.dumps(answer, ensure_ascii=False, indent=1, default=str)
        print(answer)
