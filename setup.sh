#!/usr/bin/env bash
# Nabih setup for macOS / Linux: installs the app dependencies. No model is downloaded: you choose it in the app.
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "[Nabih] Node.js 20.19+ is required: https://nodejs.org"; exit 1; }
npm install
echo "[Nabih] Setup complete. Run ./start.sh to launch Nabih, then choose a model in the app:"
echo "        - Claude, ChatGPT or Grok with your API key, or"
echo "        - any model of Ollama on this computer (free): https://ollama.com/download"
echo "          Tip, with 24 GB of graphics memory: ollama pull qwen3.6:35b-a3b"
