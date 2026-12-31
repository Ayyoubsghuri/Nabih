/** Nabih.exe: the desktop app, or the hidden engine of "nabih" in a terminal (cli/nabih.mjs starts it). */
await import(process.env.NABIH_TERMINAL === "1" ? "./engine.mjs" : "./desktop.mjs");
