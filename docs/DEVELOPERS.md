# Nabih: for developers

[Back to the first page](../README.md) · [The full guide](GUIDE.md)


## Make the exe

- **On GitHub**: every push builds it on a Windows machine (*Actions* tab → *Build Windows exe* → latest run → *Artifacts* → `Nabih-windows`).
- **On your PC**: double-click **`build-exe.bat`** (needs Node.js). `Nabih-Setup-….exe` and `Nabih-…-portable.exe` appear in `release\`.

## Web version (install once)

You need **Node.js 20.19+** ([nodejs.org](https://nodejs.org)).

### Windows

1. Double-click **`setup.bat`**. It installs the app's dependencies.
2. Double-click **`start.bat`**. The browser opens on <http://localhost:3000>.

### macOS / Linux

```bash
./setup.sh
```

```bash
./start.sh
```

Then open <http://localhost:3000> and [choose the model](GUIDE.md#choose-the-model).

## Configuration

Copy `.env.example` to `.env` to change: the model to start with (`NABIH_MODEL`), the API keys, the Ollama address (`OLLAMA_HOST`),
the context size of the local models (`NABIH_NUM_CTX`, default 32768; lower it if the GPU runs out of memory), the work folder
(`NABIH_WORK_DIR`), the port (`PORT`) and the speech model (`NABIH_WHISPER_MODEL` uses a Whisper model for everything, e.g. `Xenova/whisper-small`).

The instructions sent to the model with every request are in `data/system_prompt.md`; the acronyms are in `data/acronyms.csv`.

## Project layout

| Path | What it is |
| --- | --- |
| `server.ts` | Express server: Ollama chat loop with tool calls (streamed to the browser), file downloads, Word export |
| `server/acronyms.ts`, `server/letters.ts` | Acronyms, official letters |
| `server/files.ts` | Excel / CSV / Word / PDF tools and the Word (.docx) writer |
| `server/excelTools.ts` | Join, pivot, computed columns, compare, clean, describe, stack sheets |
| `server/smartWord.ts`, `server/pdfFigures.ts`, `data/docling/figures.py` | PDF → Word that understands charts and tables |
| `cli/arabic.mjs` | Arabic in reading order in the window of cmd (Windows draws it backwards) |
| `server/tables.ts` | Tables of Word and PDF files used as Excel data |
| `server/workMore.ts` | The most effort: the plan, then each page written, checked and improved alone, then the file |
| `server/research.ts` | The research before a document or an answer on a subject: searches, facts with their sources |
| `server/board.ts`, `boardApi.ts` | The Board: cards, layout, previews, answers with their sources, the `board` tool |
| `server/editPicture.ts` | Work on photos |
| `server/docTools.ts` | Word editing / templates / mail merge, PDF tools, conversions, PowerPoint, diagrams, file tools, memory |
| `server/officeEdit.ts` | Edit existing Excel (exceljs) and PowerPoint files keeping their formatting |
| `server/pictures.ts` | Pictures for slides and documents: files, web addresses, free pictures of Wikimedia Commons; their place on a slide |
| `server/reader.ts` | Reads documents in a separate process, so that a damaged or gigantic file cannot stop Nabih |
| `server/search.ts` | Search inside files before reading them (Word, Excel, PDF, PowerPoint, text), and what a file holds |
| `server/tableShape.ts` | What a table means (list, form, one person per column, cards): each value stays with its name and its person |
| `server/screen.ts` | "Write a letter" over an open mail: looks at the window in front (`data/apps/pc.ps1`), the model says which field gets which text, never sends |
| `server/docling.ts`, `data/docling/` | Docling (MIT): installed the first time a PDF is used, reads layout, tables, pictures and scans on the computer |
| `server/doclingCard.ts` | Docling on an NVIDIA card: PyTorch (BSD) and ONNX Runtime (MIT) for CUDA 13, downloaded when asked, in a folder beside Docling |
| `server/scan.ts`, `server/scanBoard.ts` | Scans: PaddleOCR-VL 1.8 reads the pieces found by Docling, with llama.cpp; the cards on the board, and the tables for Excel |
| `server/pdfWord.ts` | PDF → Word with the same layout |
| `server/pdfText.ts` | Text and tables of PDF files, by the place of the words |
| `server/docxText.ts` | Text and tables of Word files, fast also on very long ones |
| `server/transcribe.ts`, `server/darija.ts` | Local speech to text for voice notes and audio / video files: fihrIA-ASR (and Voxtral when asked) with llama.cpp in `bin/llama` (added by the release build, or `NABIH_LLAMA_SERVER`); Whisper large-v3 where it is missing |
| `server/translateDoc.ts` | The last Word document in another language, piece by piece, each piece compared with the original |
| `server/talk.ts` | A long recording read once, part by part; its notes serve every later request |
| `server/proof.ts` | The language of a whole Word file corrected, its layout kept |
| `server/speakers.ts` | The names of the persons of a recording, from what is said in it; requests that ask only for the text |
| `server/gpu.ts` | The graphics card for the speech models: found, tried once, used when its memory is free (`NABIH_SPEECH_GPU=off` never uses it) |
| `server/audio.ts`, `data/python/voice.*`, `data/voices` | Sound files: transcripts and subtitles, changes with ffmpeg, the voices of Pocket TTS and VoxCPM2 |
| `server/spelling.ts`, `data/spelling/`, `src/components/studio/Checked.tsx` | Arabic words that look wrong in a table, their suggestions, and the choice of the user |
| `server/excelLook.ts` | The look of the Excel files, the notes on doubtful cells |
| `server/shopAsk.ts`, `server/shops.ts` | Shopping and "search 10 websites": what is asked, then each site opened, its products and their pages |
| `server/columns.ts` | The columns of a scanned table checked by what they hold: dates, card and telephone numbers, row numbers, totals |
| `server/netSearch.ts` | The web search made for models (Parallel, free, no key; can be switched off), and the products with prices in its texts |
| `server/webKnow.ts` | What a website really has (its addresses), and when Nabih must look further before it answers |
| `server/undo.ts` | "Undo" in the window: the results of the last request |
| `server/archive.ts`, `server/compress.ts` | Archives with 7-Zip (and WinRAR to make a .rar); smaller PDF, pictures and Office files |
| `server/ffmpegTool.ts` | Any ffmpeg command on the files of the user: checked, run without a shell in a folder of its own |
| `server/hyperframes.ts`, `data/hyperframes/` | Films from an HTML page, for the online models; the list of its packages with their checksums |
| `server/automate.ts`, `server/localBrowser.ts` | Playwright scripts in the closed box of *Run code*, on the Edge or Chrome of the computer; the questions before something is sent |
| `server/render.ts` | SVG/HTML → PNG/PDF with the desktop app's built-in browser |
| `data/sound/` | Music of the videos: a loop of 5 bars and its ending (AAC, 90 beats a minute), and the strength of its low notes |
| `viewer/video.ts`, `viewer/videoData.ts` | Source of the video renderer; the figures template |
| `server/extras.ts` | Read aloud, compare documents, scheduled requests |
| `server/gis.ts`, `server/gisRead.ts` | Map data of the user: reading the formats, checks, saved layers, questions, changes |
| `server/context.ts` | Every request fits in the context of the model: what matters least is shortened first |
| `server/pptxView.ts` | Draws a PowerPoint file as slides in HTML, for the side panel and the PDF |
| `server/slideEdit.ts`, `server/slideBox.ts` | Change one slide of a PowerPoint file (tool `edit_slide`), and the box above each slide |
| `server/slides.ts`, `data/design/` | Design of the PowerPoint presentations; the styles (`scripts/build-styles.py`) |
| `server/news.ts`, `server/newsVideo.ts`, `server/newsSame.ts`, `data/news/` | News search, newspaper PDF, news video, duplicates; list of sites, classifier (from Delon) |
| `server/browser.ts`, `server/webRead.ts`, `server/siteSearch.ts`, `server/webSites.ts` | Browser control and web data; reading pages; the deep search inside a site; YouTube and live information |
| `server/video.ts`, `server/videoTemplates.ts`, `viewer/video.ts` | Video scenes, the templates and how one is chosen, and the page that draws and encodes the video |
| `server/splitAsk.ts` | "Split this Excel by service": understood and done without the model |
| `server/control.ts`, `server/apps.ts`, `server/services.ts`, `data/apps/` | Other programs and online services: the list, how each one is driven, the connections (MCP) and their keys |
| `server/room.ts` | How much of the data a model is given: limits for the local ones, everything for the others |
| `server/toolbox.ts` | What an online model is sent: the tools of the request, the others when it fetches them, long results in parts |
| `server/kept.ts`, `server/apiWork.ts` | Online models: the conversation kept whole, the check before the answer |
| `server/view.ts` | Pictures of slides, pages and drawings, for a model that sees |
| `src/components/brand/`, `scripts/build-logo.mjs` | The look: the assistant (logo and icons of every theme and of the phone), the light behind the files (`Light.tsx`), the ball while the user speaks, the words. The colours of each theme (paper, ink, light, labels) are in `src/index.css` |
| `server/tools.ts` | Tool declarations given to the model and the dispatcher |
| `server/prompt.ts` | System prompt = `data/system_prompt.md` + agent instructions |
| `src/` | React interface (chat, tool trace, File Studio: spreadsheet, chart and document editors) |
| `data/` | `system_prompt.md`, `acronyms.csv`, fonts, music, news sites, design of the presentations |
| `server/models.ts`, `server/providers.ts`, `server/keys.ts` | The models of Ollama; Claude, ChatGPT and Grok through their API; the keys |
| `scripts/setup-core.mjs` | Finds and starts Ollama |
| `electron/` | Desktop app: frameless window, starts the server inside the app; `engine.mjs` = the same without a window, for the terminal |
| `cli/`, `server/folder.ts` | `nabih` in a terminal: the conversation, the Windows command; the tools of the folder, the questions and the undo |
| `build-res/` | App icon; `.github/workflows/build-exe.yml` builds the Windows exe |
| `travail/` | Work folder: `uploads/` (your files) and `resultats/` (generated files) |
