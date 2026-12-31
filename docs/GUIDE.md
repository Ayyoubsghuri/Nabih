# Nabih: the full guide

[Back to the first page](../README.md) · [For developers](DEVELOPERS.md)

## Choose the model

The model menu is under the message box. In cmd: `/model`.

**Claude, ChatGPT, Grok (API key).** Settings → **AI models**: paste your key, then choose the model in the menu. In cmd: `/key`.

| | Key made at | Or in `.env` / `nabih.env` |
| --- | --- | --- |
| Claude (Anthropic) | <https://platform.claude.com/settings/keys> | `ANTHROPIC_API_KEY` |
| ChatGPT (OpenAI) | <https://platform.openai.com/api-keys> | `OPENAI_API_KEY` |
| Grok (xAI) | <https://console.x.ai> | `XAI_API_KEY` |

- The menu lists the models your key can use. Another one can be written by its name (`claude:<name>`, `openai:<name>`, `xai:<name>` with `/model`).
- Your messages, and what Nabih reads in your files to answer, are **sent to the provider**, and it bills your key. One request makes several calls:
  one for each round of tools, and one to check what was made (*Check the work* in the settings, `/effort low` works without it).
  A ChatGPT Plus, Claude Pro or SuperGrok subscription is not an API key.
- The keys stay in `.nabih-keys.json` in your user folder, readable by you only. Nabih sends each one to its provider and nowhere else;
  the page, the model and the commands it runs do not see them.
- Nabih never goes to an online model by itself: when Ollama is closed, it says so.
- **They can read all of your files, tables and pages, in parts**: first about 25 pages of a long document or the first rows of a long table, then the rest when the work
  needs it (up to about 100,000 tokens in one piece). Every word is paid for again at each step, so what is not needed is not sent. What holds for every model: the keys,
  the questions before deleting, running or sending, and no file of yours to a website without your request.
- They plan by themselves, see the pictures, pages and slides they make, check their work once before you see it, and keep in mind what they read and made in the conversation
  (until Nabih is closed; after that, the text of the conversation).
- **Take a recent model for real work.** The menu shows the year of an old one (`gpt-4o` is from 2024) and names a newer one of the same key.
- These models have **all the tools of Nabih**. A request starts with about 20 of them, chosen from your words; the model fetches the others by name when it needs them.
- **The tokens of each answer** are shown under it, in the window and in cmd, with the part that came from the provider's cache, which costs much less.
- Five small helpers for local models (acronym lookup, calculator, simple statistics, current time, *create document*) stay out of the list:
  they do the same with the other tools.
- Claude: when one of its recent models declines a request, Anthropic may answer with another Claude model in the same call.
  Claude Opus 5.6 needs an account with 30-day data retention.

**On your computer (Ollama, free, nothing leaves it).** Install [Ollama](https://ollama.com/download), then any model of
[its library](https://ollama.com/library), or a GGUF file (model menu → **Add a GGUF model…**).

> **Tip for local use:** `ollama pull qwen3.6:35b-a3b` works well with Nabih (about 24 GB; a GPU with 24 GB of memory, or 32 GB+ of RAM, slower).
> With less memory, a smaller one: `ollama pull qwen3:8b`.

## Nabih in the terminal (cmd)

Say the name of a file as you like ("the file gg", "الملف gg"): Nabih finds it and opens it itself. A model that refuses, only says that it made
the file, or has no tool calling is led step by step (`server/drive.ts`), and a file that was not made is never announced.

Open a folder, open cmd there (type `cmd` in the address bar of the folder), and type:

```
nabih
```

Nabih starts in that folder and works on its files: say what you want, in Arabic, Darija, French or English.
The Setup adds the command (type it in a cmd opened after the installation), and **Open Nabih here** on a right click in a
folder (Windows 11: *Show more options*). The portable exe has no command.

- *"organize these files by type"*, *"rename the photos to visit_{n}"*, *"delete the duplicate files"*, *"zip the reports"*
- *"replace 2024 by 2025 in all the Word and Excel files"*, *"convertis tous les Word en PDF"*, *"make the photos smaller"*
- *"شنو كاين فهاد الملف budget.xlsx"*, *"write what is said in the audio files"*, *"what do you see in scan.jpg"* (with a model that sees pictures)
- *"fix the error in app.py and run it"*: it reads and edits code, and runs commands
- everything of the app too: Excel, Word, PowerPoint, PDF, charts, letters, news, web, videos. A chart is a file of the folder

**It asks first** (`y` / `n`) before it deletes, moves or renames files, changes several files, or runs a command; the exact list or command is shown.
**`/undo`** puts the folder back as it was before the last request (30 requests are kept; what a command did is not included).
It never leaves the folder, except through a command you accepted; in the folders of Windows it only reads.

| | |
| --- | --- |
| `/help` `/files` `/history` `/undo` | help, files here, what was changed, put it back |
| `/gguf` | add a model from a `.gguf` file or a page of Hugging Face |
| `/model gemma4:e4b` | another model; `/model` alone: choose it with the arrow keys; `/effort low`, `medium` or `max` how much work goes into it; `/think` show or hide the thinking; `/arabic` when Arabic is shown backwards |
| `/key claude` | use Claude, ChatGPT or Grok with your API key (it is not shown); `/key claude remove` |
| `/apps` `/apps edit video` | the programs and services Nabih can use; `/key notion` gives it the key of a service, `/apps remove notion` takes it away |
| `/tools` | your own Python tools; `/tools off <name>`, `/tools on <name>` |
| `/skills` | the ways of working it has kept; `/skills remove <name>` |
| `/readonly` | look only, change nothing |
| `/open report.docx` `/browser` | open a file, show the web page |
| `/resume` `/new` `/exit` | last conversation of the folder, a new one, leave |
| Esc, Tab, ↑ | stop the work, complete a file name, last requests |

### Other programs and online services

Ask in your words, in cmd: *"take the sound out of this video with Audacity"*, *"put these tasks in my Notion"*, *"draw the plan in Blender"*. Nabih looks in its list
(542 entries: 54 programs it drives by command, 32 command lines, the others online services, 183 of them with a direct connection), says what is not installed, and uses what is there.
A program that is not in the list is used through its window, like a person does (Windows only).

- It asks (`y` / `n`, or `a` = always for this one, until Nabih is closed) before it runs a program, connects to a service, sends something or clicks in a window, and shows exactly what.
- A service opens its own sign-in page in your browser, or takes a key: `/key <service>`. The key stays on your computer, goes only to that service, and the model never sees it.
- What you send to a service goes to its maker, under its conditions. The descriptions of the list are the words of the makers.
- Local models get these tools only when the request names a program or a service: their list stays short.
- Also: Python (`run_python`), long commands in the background, the plan with its steps, questions with a list of answers, kept ways of working, and search in earlier conversations.

The programs come from [CLI-Anything](https://github.com/HKUDS/CLI-Anything), the services from
[Awesome Agent-Native Services](https://github.com/haoruilee/awesome-agent-native-services) and [goose](https://github.com/aaif-goose/goose).

One request without a conversation: `nabih "organize by type"`; `type notes.txt | nabih "summarize"`; `nabih --help` for the options.
From source: `npm run build:app`, then `node <Nabih folder>/cli/nabih.mjs` in any folder.

## Nabih on your phone

Android 10 or newer. In the window: Settings → **Phone**.

1. Switch it on. Windows may ask whether Nabih may use your network: allow **private networks**.
2. **Get the app**: scan the code with the camera of the phone. Android asks you to allow this install once, because the app does not come from the Play Store. Do this on your own Wi-Fi: on a shared one, use **Save the app as a file** and copy it to the phone with a cable.
3. **Connect a phone**: in the app, **Scan the code**. The same four figures show on both screens: say yes on the computer.

The phone is for looking: it shows the conversations of your computer while they are written, and the finished files. Touch a file to open it inside the app: Excel as tables with its sheets, PDF and PowerPoint page by page (two fingers, or two taps, to enlarge), Word, pictures and text. The three dots save it, share it or open it with another app; videos and recordings open in the player of the phone. While Nabih works you see its steps, the time and how far it is. It tells you when a work is done. When Nabih asks something in the middle of a work, you can say yes or no on the phone. Work is given on the computer only: nothing is asked or sent from the phone. To get a file at once: "send it to my phone", or the button on the file.

Nabih must be open on the computer. To reach it with the window closed too, switch on *Keep Nabih running when I close it* in the settings (off at first). Phone and computer must be on the same Wi-Fi. Away from home, put a private network such as [Tailscale](https://tailscale.com) on both.

**How it is protected**

- It is off until you switch it on, and it answers only on private networks, never on the internet.
- Everything is encrypted (TLS 1.3). The phone knows your computer by the fingerprint in the code, so another computer cannot take its place.
- The code works once, for two minutes, and your yes on the computer is needed as well.
- The key of the phone is kept in the safe place of Android, and your computer keeps only a print of it. **Remove** takes the access away at once.
- After 15 wrong tries the door stays shut for ten minutes.
- The phone cannot give work or send files to the computer. To say yes to something that removes or changes things, it asks for your fingerprint or its code.
- The conversations are not kept on the phone. It reads them from the computer when you open them.
- The app is signed on your own computer, with a key that never leaves it. A changed copy cannot be installed over it.

## The quick key

**Ctrl+Shift+Space**, in any program, opens Nabih from the right edge of the screen: a black tab with a bubble to write in. It has the tools, the model and the settings of the big window: « play weeknd starboy », « what is the weather in Rabat », « make a Word letter ». It goes on when you close the small window; press the keys again to see it. The files it makes open with a click.

When a text is selected it is taken: translate, correct, improve, sum up, explain, or ask something about it. **Replace the text** writes the new text over the old one. Leave the window open and select another text with the mouse: it takes the place of the first, and the last button is done again on it (**Follow what I select** switches this off; a text selected with the keyboard is taken with the shortcut). To explain, or to answer a question about the text, Nabih looks on the web when it needs to and shows the sites it read; only the words of the search are sent. The key can be changed or switched off in Settings.

The button with two windows, at the top of the big window, goes on in the small one with the same conversation. **Main** in the small window goes back, with what was said there.

### Writing in the program you have open (Windows)

Put the cursor in the subject of a mail, press the quick key and say « write a letter to my landlord about the leak », « réponds que je suis d'accord », « اكتب رسالة شكر ». The small window goes away for a moment; Nabih reads the window behind it, finds the fields and writes: the subject in the subject, the letter in the message. « Make it shorter » changes what it wrote.

- **It never sends**: it only puts text in fields, it presses no button and no Enter. You read it and send it.
- What you wrote stays: its text goes at the cursor, or above a signature. A filled field without the cursor is left alone, a password field always.
- With a model of your computer nothing leaves it. With Claude, ChatGPT or Grok, it asks before the picture of a program is sent.
- It uses the window you have open, with your own account, never Nabih's own browser. For a file, say so: « write a letter **in Word** ».

## What it can do

- Ask a question, or click one of the starter prompts.
- Attach files with **+** (or drag and drop). They are saved in `travail/uploads/` and the agent sees their columns.
  Examples:
  - « قسم هذا الملف حسب المصلحة » → one Excel file per service
  - « Fais la somme des montants par service, un graphique et un rapport Word »
  - « رتب المستفيدين حسب المبلغ وارسم مبيانا للعشرة الأوائل »
- **Voice notes and audio**: record with the microphone button or attach an audio / video file (MP3, WAV, M4A, OGG,
  WEBM, MP4…, up to 200 MB). It is transcribed on your computer by fihrIA-ASR, which writes French, Arabic and
  Moroccan Darija as they follow each other in one recording. One hour of sound takes about a quarter of an hour on 4 cores. A voice note sent alone is your request, and its text appears in your message.
  A model that knows Darija can put it into standard Arabic before the notes are made, once, and it is kept
  (Settings → *Darija model*, or `/darija` in cmd), for example Atlas-Chat 9B, installed with one button there or with `/darija install`;
  without one, the Darija stays as it was said.
  Ask for a Word file or subtitles (srt, vtt), or "who says what": each line then has its speaker (a tool of about 140 MB, installed once).
  The model is downloaded once,
  the first time, into `travail/.nabih/models/`; after that it works offline. Ask for Voxtral (Mistral AI) by name to use it instead: two models of 3.2 and 3.6 GB, 11 GB of memory, about ten times slower.
- **Change a sound** (*Edit audio*): cut, remove a part, split, join, music under a voice, convert, volume, speed, less noise, no silences,
  the sound of a video. The first file stays as it was. ffmpeg (about 40 MB) is downloaded the first time
- **Scans and PDFs are read once for each conversation**; say "scan it again" to read one anew.
- **Check the spelling of an Arabic table**: the doubtful words are yellow on the board, in the Excel panel and in the Excel file, each with a suggestion; you correct or keep each one, and it is saved in the Excel file.
- **Archives** (*Archive*, window and cmd): opens zip, rar, 7z, tar, gz, iso, cab, with a password or in parts; makes zip, 7z and tar, and rar when WinRAR is installed.
- **Smaller files** (*Make smaller*, window and cmd): PDF, pictures, Office files, videos and sounds, by level or under a size in MB. The originals are kept.
- **Work on a video** (*ffmpeg*, window and cmd): cut, join, compress, convert, turn, burn subtitles, logo, GIF, pictures out of a video… in plain words, or an ffmpeg command. The result is a new file.
- **A video with its own design** (*HyperFrames*, only with Claude, ChatGPT or Grok): the model writes a web page, HyperFrames films it on your computer with your Edge or Chrome. Ask then for changes in words. Downloaded with the first such video (about 220 MB on the disk).
- **Automate a website** (*Playwright*): the same steps on many pages, or a form for each row of a file, in your Edge or Chrome with a profile of its own (sign-ins there are kept until you clear the data in Settings). Say "show me the browser" to watch or to sign in yourself.
- **Plan first** (local models): for each request the agent first writes a JSON plan in the thinking panel (intent, constraints,
  missing information, decision, steps, stop condition). It then executes those steps, asks you for what is missing
  (*clarify*), or explains why it cannot do it (*abstain*). Turn it off in Settings → *Plan before acting*.
- **Checked work**: an online model looks once more at what it made, then answers. With a local model, when the agent says it is done, Nabih reviews the real results (the text of the Word file, the rows of
  the Excel file, the tool outputs) against your request, your files and quality standards (e.g. a letter must
  have all its parts). Problems send it back to fix them, up to twice, before you see the answer.
  Turn it off in Settings → *Check the work*.
- **Any other task**: the agent writes and runs JavaScript (tool *Run code*) on your files, reads the result,
  fixes its own errors and tries again. Examples: « compare ces deux fichiers et liste les bénéficiaires en double »,
  « زيد عمود نسبة كل مصلحة من المجموع ورتب المصالح ». The code runs isolated in a worker: no internet, no
  system access, only the Nabih folder, 60 s limit. Click the tool card to see the code it ran.
- **GGUF models**: model menu → **Add a GGUF model…** Choose a `.gguf` file of the computer (those of Downloads, Documents and LM Studio are listed), or paste its page
  on Hugging Face. A model in several files, or with its picture part (`mmproj`) in the same folder, is added whole. In cmd: `/gguf`, `/gguf C:\models\model.gguf`,
  `/gguf huggingface.co/unsloth/Qwen3-8B-GGUF`. Ollama keeps its own copy: the `.gguf` file can be deleted afterwards.
- **Other models**: the model menu under the message box lists every model installed in Ollama, and those of your API keys.
  Local models without tool support are led step by step; thinking levels are used only by models that support them.
- **Web and browser**, live in the side panel (you can click and watch too), with tabs:
  - *Search the web*: searches and reads the first pages in one step; *Read web pages*: up to 8 at once
  - *Search inside the site*: goes through one website by itself (its search box, its map, its links several levels down, the next pages)
    until it finds, and gives the page with the way to it
  - *Open page* and *Use the page*: click, type, fill a whole form, choose, scroll, press keys, drag, upload, tabs, play / pause / seek
    videos. Several actions in one step, by the words on the page (« click Subscribe »)
  - *Web data to Excel*: tables, lists, comments, contacts, pictures, the details of a page or only the fields you name, through several
    pages, and the page of each row if asked
  - *YouTube*: search (all the result pages, by a word of the title), play, another one, details with comments, transcript, to Excel
  - *Live information*: weather, exchange rates, prayer times, places, Wikipedia
  - *Download* and *Save page* (PDF, picture, text)

  Clear orders (« open hespress.com », « scroll down », « play … on youtube ») are done at once, without a planning step. Nabih never types
  passwords (sign in yourself in the page), and asks before paying, sending, publishing, deleting or giving one of your files to a site.
  Can be switched off in the settings.
- **By itself, at a given time** (*Schedule*): "make the newspaper PDF every morning at 8", "كل صباح…", "chaque lundi…". Uses the Windows Task
  Scheduler (Setup version); list and remove them by asking. What needs a yes (deleting, moving, commands) is not done alone
- **Read aloud** (*Read aloud*): a text or a document with the voices of Pocket TTS (French, English, Spanish, German, Italian, Portuguese, Dutch;
  installed the first time) and, for Arabic, of VoxCPM2 (a man or a woman; 3.6 GB, the first time; 8 GB of memory; without a graphics card about 4 minutes for one minute of speech), also saved as WAV or MP3. **Compare documents**: two versions of a
  Word / PDF / PowerPoint / text file, word by word, with a Word table of the differences
- **News** (*Search news*, *Read article*, *Newspaper PDF*, *News video*, *News sites*): the 63 news sites and the classifier of
  [Delon](https://github.com/Ayyoubsghuri/Delon-News-Feed-Classifier). Nabih reads their feeds, uses their own search and Google News for
  older news, reads the articles and keeps the same story once (same link, copied text, or told again under another title), and prints the newspaper أخبار اليوم (or any topic) as an A4 PDF: laid out as a magazine with the photos of the articles: the news of **today**, or of the period you name ("this week", "3 أيام", "hier"). Needs internet
  « دير ليا فيديو ديال الأخبار », "news video of this week", "put them in a video": the same news as an **MP4 instead of the newspaper**,
  with the headline, photo, summary and source of each ("reel" = tall, for the phone).
- **Map videos**: « a map video of a trip from Rabat to Paris », countries lit up or coloured by a figure, your own places.
  The map (`data/map`) is made with Natural Earth, public domain, in its edition for Morocco; some towns of Morocco come from
  [GeoNames](https://www.geonames.org) (CC BY 4.0)
- **My tools**: your own Python scripts (`Documents\Nabih\my-tools`) and connected tools (MCP), used like the others and kept on
  your computer. The first line says what the script does; `def run(price: float, rate: float = 20)` says what it asks for; `needs: qrcode`
  names the libraries to download, `names: price with tax, prix TTC` other names for it. A script without `run` gets its arguments like on a command line
- **Start over**: Settings → *Clear data…*
- **Videos** (*Make video*, *Edit video*): MP4 made on your computer from scenes (titles, texts, lists, big numbers,
  animated charts and pictures), for screen, phone or square. They have music: the scenes change on its beat and it ends with the video ("without music" = silent). It does not film or invent images.
  Say how long ("a 5 minute video about the port of Tanger Med", up to 15 minutes) or "detailed": the film is researched and planned scene by scene, with photos and
  a voice that tells it (Pocket TTS; VoxCPM2 in Arabic), subtitles and its sources.
  Eight **templates**, chosen from the words of the request (« فيديو تهنئة », "news video", "reel for Instagram"),
  or by name (« بقالب رسمي », "use the news template").
- **Your map data (GIS)** (*Import map data*, *GIS layers*, *Search the map data*, *Edit map data*): attach a CSV or Excel file with
  coordinates, GeoJSON, KML / KMZ, GPX, Shapefile (.zip) or GeoPackage. The coordinate system is found (degrees, Moroccan
  Lambert, UTM), each line is checked, and the layer is kept for the next conversations (with its earlier versions). Then ask for
  the places near a point, totals by a column, corrections, or an export to GeoJSON, CSV, Excel or KML.
- **Dashboards** (*Create dashboard*): key figures, main chart with periods and comparison, ranking and shares, from
  your numbers or an Excel / CSV file.
- **Administration tools**:
  - *Official letter*: « اكتب رسالة من مصلحة المعلوميات إلى السيد المدير حول … » → a Word letter with the header, the sender and the
    recipient you give, الموضوع / المرجع, the official salutation and closing, signature and copies.
    The model writes only the body.
  - *Organisation chart*: « ارسم الهيكل التنظيمي » → an image of the chart, from the names you give or a file.
  - *Acronyms*: « ما معنى DGCT؟ » (25 acronyms: DGCT, ONEE, ORMVA, ANCFCC, TGR, …).
- **Excel tools**: join two files by an identical column (*Join files*, like VLOOKUP), pivot tables, computed columns (« {الذكور} + {الإناث} », percent, rank),
  compare two versions, clean (spaces, duplicates, merged cells), profile a file, stack all sheets,
  split by a column, filter, merge, group statistics, charts. Every one of them also reads the tables of Word and PDF files.
- **Edit your Office files, formatting kept** (your file in `uploads/` is never changed; the edited copy goes to `resultats/`):
  - *Excel*: change cells or the rows where a column has a value, add / delete rows and columns, rename columns,
    formulas, a total row, sort, colours, bold, number formats, freeze the header, add / delete / rename sheets.
  - *Word*: replace texts, insert or delete paragraphs, add / change / delete table rows and cells.
  - *PowerPoint*: read the slides, add, replace or remove pictures (your files, or free pictures found on the web), replace texts, delete, duplicate (new slide with the same design) and reorder slides.
- **Word, PDF, PowerPoint**: fill a
  template (`{{name}}` or `«name»`), mail merge (one letter per Excel row), merge Word files, pictures and charts inside
  Word reports; PDF merge / split / extract / delete / reorder / rotate / page numbers / watermark / images to PDF;
  conversions (Excel ↔ CSV / JSON / PDF / Word, Word → PDF / text, PowerPoint → PDF, PDF → Word (see below) / text / Excel tables, SVG → PNG…);
  PowerPoint presentations (right-to-left, with pictures, figures, steps, real charts, tables and notes, in the green design below; "in blue", "dark" or one of 27 other styles if you name it; else Nabih picks one for a clear subject such as medicine or AI, and an online model chooses the one that fits), shown slide by slide beside the chat and full screen (*Present*); flowcharts of procedures.

  **A small box above each slide** changes that slide only, its design or its data ("the five biggest services as a pie", "dark background", "add a slide after this one"), with a paperclip for your Excel or picture, and Undo.

- **Scans → board and Excel**: attach a scanned PDF, or a photo of a document (*"put all the tables in Excel"*). Docling finds the texts and the tables, [PaddleOCR-VL 1.8](https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.8) reads them on your computer (1.8 GB, downloaded with the first scan; Settings → *Reader of scans*, `/scan` in cmd). Pages and tables become cards on the board of the conversation; what you correct or delete there is what goes into Excel. Tilted pages are straightened, tables are read whole, doubtful figures are looked at twice, totals are added up, and what is still not sure is marked under the table. *Best accuracy* (`/scan best`) reads each table cell by cell, slower; `/scan normal` turns it off.
- **PDF → Word that understands** (*"convert this PDF to Word"*): with [Docling](https://github.com/docling-project/docling), on your computer. Titles, paragraphs and tables are
  put in order (a table cut by two pages is one table again, totals are checked), and the **pictures are understood**: bar, line and pie charts become
  real Word charts with their data (right click → *Edit data*).
  How it reads them: the words printed in the PDF first, then the bars, slices, lines and colours are measured, then **your model looks at the picture too** if it sees pictures
  (like `qwen3.6:35b-a3b`): a figure is kept only when it agrees with what is printed or measured. Figures that are not printed are marked **≈** beside the original picture;
  what is not understood stays the original picture. Maps and schemas get a few words of explanation.
  Optional small model made for charts (IBM Granite Vision, 3.3 GB): `ollama pull hf.co/ibm-granite/granite-vision-4.1-4b-GGUF:Q4_K_M`.
  *"with the same layout"* gives an exact copy of the pages instead.
- **Effort** (under the chat box, `/effort` in cmd) is how much work goes into a request; how long the model thinks is another choice. **Low**: a quick draft, without a plan and
  without a check. **Medium**, the usual one: planned, made, then checked. **Max**: for Word, PowerPoint, PDF and videos, Nabih reads all your files, writes
  what each page, slide or scene will say, then makes them one at a time: it takes the data that page needs, writes it, checks every figure against your files,
  reads it again and improves it. At the end it reads the whole, and only then makes the file. It takes several times longer and gives much better documents.
  With a model of your computer, a presentation, and a report on a subject, are made this way with Medium too (Low, or the word "quick", gives a fast draft).
- **Research before writing**: for a subject without a file ("make a PowerPoint about …", "do a research on …") Nabih first reads the web from several sides, writes each fact
  down with its source, searches again for what is missing, and puts the sources on the slides, at the end of the report or under the answer.
- **Board**: a tab beside the chat where files, web pages, notes, claims, questions and decisions are cards joined by links. Ask some of them or all: each
  sentence of the answer has a number that opens the page, slide or row it comes from. **Make** turns the chosen cards into a Word, PowerPoint, PDF, Excel, chart or video;
  the chat fills it ("make a mind map of the water programme"). Opens and saves `.canvas` files. Idea from [Knovum](https://github.com/madebyzan/knovum).

- **Photos** (`edit_picture`): background off or replaced by a colour, identity photo, larger and sharper, crop, resize, light, black and white, on your computer
  An object erased, grain or blur taken away, old photos in colours, voice and music of a song in two files, a recording without its noise: how the models are used comes from [NextGenUp](https://github.com/riponcm/nextgenUp) (Ripon Chandra Malo, MIT);
  models downloaded the first time: [LaMa](https://github.com/advimman/lama), [SCUNet](https://github.com/cszn/SCUNet), [DDColor](https://github.com/piddnad/DDColor) (Apache-2.0), [NAFNet](https://github.com/megvii-research/NAFNet), [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet), [Demucs](https://github.com/facebookresearch/demucs) (MIT).
  ([ISNet](https://github.com/xuebinqin/DIS), Apache-2.0, downloaded the first time; [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN), BSD-3).
- **Files and memory**: search a text inside all the files (Excel cells, Word paragraphs, PDF pages), find, write, edit,
  copy, rename or delete files in the work folder; « تذكر أنني أفضل الأجوبة القصيرة » keeps a note for the next conversations.
- Generated HTML, SVG, PDF and images open in the side panel (*Preview* tab).
- The reasoning depth selector (Low / Medium / High) controls how much the model thinks before answering.
- The settings panel lets you turn the tools off or add your own extra instructions.
- **The window**: the bar at the top has every page (Home, Board, Files, Excel, Charts, PDF, Trace). *Home* shows the last files Nabih made, a click opens one; *See all* lists them all. The buttons on the right open the settings, give the whole window to the files, or only to the conversation.
- **Themes** (settings panel): *Ember* (orange, the one at the start), *Horizon* (blue), *Cobalt*, *Emerald*, *Slate* (grey), *Amber*: each has a calm colour for the conversation and a coloured light behind the files, in light (the one at the start) and dark.

## Troubleshooting

- **"Ollama is not reachable"**: start the Ollama app (or `ollama serve`).
- **"Choose a model first"**, **"The model … is not installed"**: see [Choose the model](#choose-the-model).
- **"The API key was refused"**, **"there is no credit left"**: check the key and the balance on the page of the provider.
- **Slow or out of memory**: set `NABIH_NUM_CTX=16384` in `.env`, and choose *Low* reasoning.
- **Arabic PDF export**: PDFs with Arabic open the browser's print dialog; choose *Save as PDF*. Word export (.docx) is
  generated directly.
