<p align="center"><img src="public/logo.svg" width="96" alt=""></p>
<h1 align="center">Nabih</h1>
<p align="center">The AI agent that sees, thinks and works on your computer.<br>It answers in Arabic, Darija, French and English, with a free model on your own computer or with your API key.</p>
<p align="center"><b><a href="https://github.com/Ayyoubsghuri/Nabih/releases/latest">Download for Windows</a></b> · <a href="docs/GUIDE.md">Full guide</a> · <a href="CHANGELOG.md">What is new</a> · <a href="docs/DEVELOPERS.md">For developers</a></p>

![The window of Nabih](docs/window.jpg)

## What it does

| | |
| --- | --- |
| **Documents** | Official letters, Word reports, PowerPoint presentations, PDF. It also edits your own files and keeps their formatting. |
| **Excel** | Split, join, filter, clean, compare, pivot tables, charts and dashboards. |
| **Scans and PDFs** | Tables of a scan or a photo put in Excel, PDF turned into Word, doubtful Arabic words marked for you to check. |
| **Audio** | French, Arabic and Darija recordings written down, with who speaks, then a report. It also reads texts aloud. |
| **Videos** | News, maps, figures and presentations as MP4, with music and a voice. |
| **Web** | Searches, opens the sites and goes through their pages, and puts what it finds in Excel. |
| **Your phone** | An Android app: see your conversations, be told when the work is done, open the result, say yes or no when Nabih asks. |
| **Your computer** | In the small window: works in the Excel, Word or PowerPoint file, the folder, the web page or the Outlook that is open in front of you, and changes the settings of Windows. Also archives and smaller files. |

Ask in your own words:

- « اكتب رسالة من مصلحة المعلوميات إلى السيد المدير حول … »
- « قسم هذا الملف حسب المصلحة »
- « Fais la somme des montants par service, un graphique et un rapport Word »
- "Put all the tables of this scan in Excel"

## Start

1. **[Download](https://github.com/Ayyoubsghuri/Nabih/releases/latest)** `Nabih-Setup-….exe` and open it. No admin rights needed. If Windows says "Windows protected your PC" (the exe is not code-signed): **More info → Run anyway**.
2. **Choose a model**, in the menu under the message box:
   - **on your computer, free**: install [Ollama](https://ollama.com/download), then for example `ollama pull qwen3.6:35b-a3b` (24 GB of graphics memory) or `ollama pull qwen3:8b` (smaller);
   - **online**: Claude, ChatGPT or Grok, with your API key in Settings → **AI models**.
3. **Ask**, and attach your files with **+**. The results are in `Documents\Nabih`.

**You had Nabih?** It is the same app with a new name. Install over it: everything stays, also your files in `Documents\Nabih`.

## In cmd

Open a folder, type `cmd` in its address bar, then:

```
nabih
```

It works on the files of that folder. It shows you what it does, asks before it deletes, closes, sends or pays, and `/undo` puts the folder back. (`/yes`: be asked before every step.) [All the commands](docs/GUIDE.md#nabih-in-the-terminal-cmd)

`nabih gaia` asks your own model the 53 questions of the public [GAIA](https://huggingface.co/datasets/gaia-benchmark/GAIA) test, level 1, and gives the score. `nabih gaia 5` asks only five.

## On your phone

Settings → **Phone** → **Connect a phone**, then scan the code with your Android phone (Android 10 or newer). The app comes from your own computer, not from the Play Store, so Android asks you to allow it once.

Phone and computer must be on the same Wi-Fi. Away from home, a private network such as [Tailscale](https://tailscale.com) on both does the same. [How it is protected](docs/GUIDE.md#nabih-on-your-phone)

## Your data

- With a model on your computer, your files, recordings and scans stay on it. A web search sends the words searched.
- With Claude, ChatGPT or Grok, your messages and what is read in your files to answer go to that provider, which bills your key.
- Nabih never goes to an online model by itself. Your keys stay in your user folder, and the model never sees them.

## Thanks

- [CLI-Anything](https://github.com/HKUDS/CLI-Anything) (Apache-2.0): the programs driven by command. [goose](https://github.com/aaif-goose/goose) (Apache-2.0) and
  [Awesome Agent-Native Services](https://github.com/haoruilee/awesome-agent-native-services) (CC0): the services. Details in `data/apps/SOURCES.txt`.
- [ppt-agent-skill](https://github.com/Akxan/ppt-agent-skill) (MIT, © 2025 sunbigfly): the styles of the presentations and their method (`data/design/LICENSE-ppt-agent-skill.txt`).
- [Agent S](https://github.com/simular-ai/agent-s) (Apache-2.0, Simular): the script that works in the window of a program (`data/apps/pc.ps1`), adapted for Nabih.
- [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) (code MIT; model and voices by Kyutai, [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/)): the voices that read aloud.
- [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) (Apache-2.0, OpenBMB), as converted by [ggml-org](https://huggingface.co/ggml-org/VoxCPM2-GGUF): the voices that read Arabic. The clips in `data/voices` were made with it.
- [Supertonic 3](https://github.com/supertone-inc/supertonic) (code MIT; model by Supertone Inc., [OpenRAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE), whose rules of use you accept by using it): the voice of the conversations. It is a machine voice, not a person.
- [Voxtral Mini 4B Realtime](https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-2602) and its [Arabic version](https://huggingface.co/mistralai/Voxtral-Mini-4B-Realtime-Arabic) (Apache-2.0, Mistral AI), as converted by [ggml-org](https://huggingface.co/ggml-org/Voxtral-Mini-4B-Realtime-2602-GGUF) and [mradermacher](https://huggingface.co/mradermacher/Voxtral-Mini-4B-Realtime-Arabic-GGUF): what is said in recordings, when asked for.
- [PaddleOCR-VL 1.8](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.8-GGUF) (Apache-2.0, PaddlePaddle): the reader of scans, downloaded from their page.
- [Whisper large-v3](https://huggingface.co/openai/whisper-large-v3) (Apache-2.0, OpenAI), as [converted by onnx-community](https://huggingface.co/onnx-community/whisper-large-v3-ONNX): the same, when Nabih is started from its source without llama.cpp.
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0), with the segmentation model of [pyannote](https://github.com/pyannote/pyannote-audio) (MIT) and a voice print of [WeSpeaker](https://github.com/wenet-e2e/wespeaker) ([CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/)): who speaks in recordings.
- [FFmpeg](https://ffmpeg.org) (GPL), downloaded as a separate program from [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg): reads and changes sounds and videos.
- [7-Zip](https://www.7-zip.org) (GNU LGPL 2.1 with the unRAR restriction, © Igor Pavlov; RAR code © Alexander Roshal), as compiled in [7z-wasm](https://github.com/use-strict/7z-wasm): opens and makes archives. Its RAR code may not be used to develop a RAR (WinRAR) compatible archiver.
- [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0, HeyGen), downloaded from npm with the first film: makes a video from a page, with the ffprobe of FFmpeg (GPL), a separate program from [ffprobe-installer](https://www.npmjs.com/package/@ffprobe-installer/ffprobe). It brings [GSAP](https://gsap.com) (its own standard licence, free to use).
- [ar-corrector](https://pypi.org/project/ar-corrector/) (MIT, © 2021 Bassel Kassem): its list of Arabic words and its way to look for near words (`data/spelling/LICENSE-ar-corrector.txt`).
- [GeoNames](https://www.geonames.org) (CC BY 4.0): the Arabic names of the places of Morocco, for the spelling check (`data/spelling/SOURCE-ma.txt`).
- [ZXing](https://github.com/zxing/zxing) (Apache-2.0): reads the code in the phone app. [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT, © Kazuhiko Arase): draws it.
- [Playwright](https://github.com/microsoft/playwright) (Apache-2.0, Microsoft): the automation of websites.
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause, © Jeff Hlywa): the rules of chess.
- [ws](https://github.com/websockets/ws) (MIT): the line to the browser helper.
- [Chal](https://github.com/namanthanki/chal) (MIT, © Naman Thanki): the chess engine that finds the good moves (`chess-engine/`).
- [hyparquet](https://github.com/hyparam/hyparquet) (MIT, Hyperparam): reads the questions of the GAIA test.
- [croner](https://github.com/Hexagon/croner) (MIT, © Hexagon): the times of the cron requests. [ImapFlow](https://github.com/postalsys/imapflow) and [Mailparser](https://github.com/nodemailer/mailparser) (MIT, © Postal Systems OÜ / Andris Reinman), [Nodemailer](https://github.com/nodemailer/nodemailer) (MIT-0, © Andris Reinman): the mail.
- [sqlite-vec](https://github.com/asg017/sqlite-vec) (MIT, © 2024 Alex Garcia) and [Qwen3-Embedding](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) (Apache-2.0, Qwen), downloaded by Ollama only when you install it: finding by meaning.
