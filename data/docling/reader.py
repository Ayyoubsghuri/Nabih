"""Reads PDF files with Docling (MIT) for Nabih: titles, paragraphs, lists, tables, pictures, page by page.

One line of JSON in, lines of JSON out. Started by server/docling.ts with `python -I`; nothing goes to the internet:
the models are already in the folder given by NABIH_DOCLING_MODELS.
"""
import io
import json
import os
import re
import sys
import time
import unicodedata
from pathlib import Path

OUT = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n")
os.dup2(2, 1)  # what the libraries print never mixes with the answers
MODELS = Path(os.environ["NABIH_DOCLING_MODELS"])
# PyTorch and ONNX Runtime for the graphics card, when they are installed: found before those for the processor.
CARD = os.environ.get("NABIH_DOCLING_CARD")
if CARD:
    sys.path.insert(0, CARD)
GROUP = 6
AR = re.compile(r"[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufeff]")
LATIN = re.compile(r"[A-Za-zÀ-ÿ0-9]")


def say(**o):
    OUT.write(json.dumps(o, ensure_ascii=False) + "\n")
    OUT.flush()


def clean(s):
    # Presentation forms of Arabic letters become the letters themselves, so that searching finds them.
    s = "".join(unicodedata.normalize("NFKC", c) if "\ufb50" <= c <= "\ufdff" or "\ufe70" <= c <= "\ufeff" else c for c in s or "")
    s = re.sub(r"[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640]", "", s)
    return re.sub(r"\s+", " ", s).strip()


FLIP = str.maketrans("()[]{}«»", ")(][}{»«")


def ordered(words):
    """Words of one line (text, left, right) in reading order. Latin words and numbers inside Arabic keep their own order."""
    words = sorted(words, key=lambda w: w[1])
    ar = sum(1 for w in words if AR.search(w[0]))
    lat = sum(1 for w in words if re.search(r"[A-Za-zÀ-ÿ]", w[0]))
    if not ar or ar < lat:
        return " ".join(w[0] for w in words)
    out, run = [], []

    def close():
        # In Arabic the bracket that opens "(Programme 2026)" is drawn at its right, and the other at its left.
        if run:
            line = run[::-1]
            head = re.match(r"^[()\[\]«»]+", line[0])
            tail = re.search(r"[()\[\]«»]+$", line[-1])
            if head and not re.search(r"[)\]»]$", line[0]):
                line[0] = line[0][head.end():]
                line[-1] += head.group(0)
                tail = None if len(line) == 1 else tail
            if tail:
                line[-1] = line[-1].replace(tail.group(0), "", 1) if not head else line[-1]
                line[0] = tail.group(0) + line[0]
            out.extend(line)
            run.clear()

    for w in reversed(words):
        if not AR.search(w[0]) and LATIN.search(w[0]):
            run.append(w[0])
            continue
        close()
        out.append(w[0])
    close()
    return " ".join(out)


def turned(s):
    """The model that reads Arabic pictures gives the letters from left to right: put them back in reading order."""
    if not AR.search(s):
        return s
    s = s[::-1].translate(FLIP)
    # Numbers and Latin words were already right.
    return re.sub(r"[A-Za-zÀ-ÿ0-9²³%]+(?:[.,:/'’@_ -]+[A-Za-zÀ-ÿ0-9²³%]+)*", lambda m: m.group(0)[::-1], s)


class Words:
    """The words of a page and where they are (origin at the top left)."""

    def __init__(self, page, ocr):
        self.words = []
        h = page.size.height if page.size else 0
        cells = []
        if ocr:
            cells = page.cells
        elif page.parsed_page is not None:
            cells = page.parsed_page.word_cells
        for c in cells:
            b = c.rect.to_bounding_box().to_top_left_origin(h)
            t = clean(turned(c.text) if ocr else c.text)
            if t:
                self.words.append((t, b.l, b.t, b.r, b.b))

    def size(self, b):
        """Size of the letters on a scan, from the height of its lines."""
        tall = sorted(w[4] - w[2] for w in self.words if b.l - 1 <= (w[1] + w[3]) / 2 <= b.r + 1 and b.t - 1 <= (w[2] + w[4]) / 2 <= b.b + 1)
        return round(tall[len(tall) // 2] * 0.67 * 2) / 2 if tall else None

    def inside(self, b):
        got = [w for w in self.words if b.l - 1 <= (w[1] + w[3]) / 2 <= b.r + 1 and b.t - 1 <= (w[2] + w[4]) / 2 <= b.b + 1]
        got.sort(key=lambda w: (w[2] + w[4]) / 2)
        rows = []
        for w in got:
            y, tall = (w[2] + w[4]) / 2, w[4] - w[2]
            if rows and abs(rows[-1][0] - y) < max(tall, rows[-1][1]) * 0.55:
                rows[-1][2].append((w[0], w[1], w[3]))
            else:
                rows.append([y, tall, [(w[0], w[1], w[3])]])
        return clean(" ".join(ordered(r[2]) for r in rows))


class Look:
    """How the text of a page is written: size, bold, colour. Read from the file itself."""

    def __init__(self, pdf, no):
        import pypdfium2.raw as raw

        self.raw, self.page = raw, pdf[no - 1]
        self.text = self.page.get_textpage()
        self.width, self.height = self.page.get_size()

    def of(self, b):
        raw, sizes, bold, serif, colours, n = self.raw, {}, 0, 0, {}, 0
        tall = max(b.b - b.t, 1)
        import ctypes

        for i in range(24):
            x = b.l + (b.r - b.l) * ((i % 8) + 0.5) / 8
            y = b.t + tall * (0.15, 0.5, 0.85)[i // 8]
            k = raw.FPDFText_GetCharIndexAtPos(self.text, x, self.height - y, 6, 6)
            if k < 0 or not self.text.get_text_range(k, 1).strip():
                continue
            m = raw.FS_MATRIX()
            raw.FPDFText_GetMatrix(self.text, k, m)
            size = round(raw.FPDFText_GetFontSize(self.text, k) * (m.c**2 + m.d**2) ** 0.5 * 2) / 2
            sizes[size] = sizes.get(size, 0) + 1
            buf, flags = ctypes.create_string_buffer(200), ctypes.c_int()
            raw.FPDFText_GetFontInfo(self.text, k, buf, 200, ctypes.byref(flags))
            bold += 1 if re.search(rb"bold|black|heavy|semib", buf.value, re.I) else 0
            serif += 1 if re.search(rb"times|serif|roman|nimbusrom|garamond|georgia|cambria|^[A-Z+]*cm[rbt]", buf.value, re.I) and not re.search(rb"sans", buf.value, re.I) else 0
            c = [ctypes.c_uint() for _ in range(4)]
            if raw.FPDFText_GetFillColor(self.text, k, *[ctypes.byref(v) for v in c]):
                h = "%02X%02X%02X" % tuple(v.value & 255 for v in c[:3])
                colours[h] = colours.get(h, 0) + 1
            n += 1
        if not n:
            return {}
        out = {"size": max(sizes, key=sizes.get)}
        if bold * 2 > n:
            out["bold"] = True
        if serif * 2 > n:
            out["serif"] = True
        colour = max(colours, key=colours.get) if colours else "000000"
        if colour != "000000":
            out["color"] = colour
        return out


def aligned(words):
    """The rows and columns of words that stand in line; [] when they do not."""
    rows = []
    for w in sorted(words, key=lambda w: w[2] + w[4]):
        y, tall = (w[2] + w[4]) / 2, w[4] - w[2]
        if rows and abs(rows[-1][0] - y) < 0.6 * max(tall, rows[-1][1]):
            rows[-1][2].append(w)
        else:
            rows.append([y, tall, [w]])
    rows = [r[2] for r in rows]
    if len(rows) < 2 or max(map(len, rows)) < 2:
        return []
    mids = sorted((w[1] + w[3]) / 2 for w in max(rows, key=len))
    out = []
    for r in rows:
        line = [""] * len(mids)
        for w in r:
            k = min(range(len(mids)), key=lambda i: abs(mids[i] - (w[1] + w[3]) / 2))
            if line[k]:
                return []
            line[k] = w[0]
        out.append(line)
    if sum(1 for r in out for t in r if t) < 0.85 * len(out) * len(mids):
        return []
    # An Arabic table begins at the right.
    return [r[::-1] for r in out] if sum(1 for w in words if AR.search(w[0])) * 2 > sum(1 for w in words if re.search(r"[^\W\d_]", w[0])) else out


def grid_of(item, words, height, ocr):
    d = item.data
    rows = [["" for _ in range(d.num_cols)] for _ in range(d.num_rows)]
    joined, heads = [], set()
    for c in d.table_cells:
        t = clean(c.text)
        if words and c.bbox and (ocr or AR.search(t)):
            t = words.inside(c.bbox.to_top_left_origin(height)) or (turned(t) if ocr else t)
        for r in range(c.start_row_offset_idx, min(c.end_row_offset_idx, d.num_rows)):
            for k in range(c.start_col_offset_idx, min(c.end_col_offset_idx, d.num_cols)):
                rows[r][k] = t
                if c.column_header:
                    heads.add(r)
        if c.row_span > 1 or c.col_span > 1:
            joined.append([c.start_row_offset_idx, c.start_col_offset_idx, c.row_span, c.col_span])
    # The cell above "Programme" in a title of two lines is the same cell.
    for r in sorted(heads):
        for k in range(d.num_cols):
            if not rows[r][k] and r + 1 in heads and rows[r + 1][k] and not any(j[0] <= r + 1 < j[0] + j[2] and j[1] <= k < j[1] + j[3] for j in joined):
                rows[r][k] = rows[r + 1][k]
                joined.append([r, k, 2, 1])
    # Where the columns end: half way between their texts.
    side = [[c.bbox for c in d.table_cells if c.bbox and c.start_col_offset_idx == k and c.col_span == 1 and clean(c.text)] for k in range(d.num_cols)]
    cols = None
    if all(side) and item.prov:
        t = item.prov[0].bbox
        cut = [t.l] + [(max(b.r for b in side[k]) + min(b.l for b in side[k + 1])) / 2 for k in range(d.num_cols - 1)] + [t.r]
        cols = [round(b - a, 1) for a, b in zip(cut, cut[1:])]
        if min(cols) < 6:
            cols = None
    texts = [t for r in rows for t in r if re.search(r"[^\W\d_]", t)]
    # An Arabic table begins at the right.
    if texts and sum(1 for t in texts if AR.search(t)) * 2 > len(texts):
        rows = [r[::-1] for r in rows]
        joined = [[r, d.num_cols - c - w, h, w] for r, c, h, w in joined]
        cols = cols and cols[::-1]
    return rows, joined, sorted(heads), cols


def from_right(rows):
    """Did grid_of put this table from right to left?"""
    texts = [t for r in rows for t in r if re.search(r"[^\W\d_]", t)]
    return bool(texts) and sum(1 for t in texts if AR.search(t)) * 2 > len(texts)


def beside(name):
    """Another file of this folder: Python started alone does not look for it here."""
    import importlib.util

    spec = importlib.util.spec_from_file_location(name, Path(__file__).parent / f"{name}.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


FIGURES = beside("figures")
RULED = beside("ruled")
KINDS = "docling-project--DocumentFigureClassifier-v2.5"
CONVERTERS = {}


def converter(kind, device="cpu"):
    if (kind, device) in CONVERTERS:
        return CONVERTERS[kind, device]
    if CARD:
        # Before ONNX Runtime: it uses the libraries of NVIDIA that PyTorch brings.
        import torch  # noqa: F401
    from docling.datamodel.accelerator_options import AcceleratorOptions
    from docling.datamodel.base_models import InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions, RapidOcrOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    RULED.install()
    o = PdfPipelineOptions(artifacts_path=str(MODELS))
    o.accelerator_options = AcceleratorOptions(num_threads=max(2, min(8, (os.cpu_count() or 4) - 1)), device=device)
    o.do_table_structure = True
    o.generate_picture_images = True
    o.generate_parsed_pages = True
    o.images_scale = 1.6
    # What each picture is: a chart, a map, a photo, a logo…
    o.do_picture_classification = (MODELS / KINDS / "model.safetensors").exists()
    o.do_ocr = kind != "text"
    if o.do_ocr:
        import rapidocr

        inside = Path(rapidocr.__file__).parent / "models"
        # The check for lines upside down is wrong for short Arabic words: "قروية" was lost.
        r = RapidOcrOptions(force_full_page_ocr=True, use_cls=False)
        r.det_model_path = str(inside / "PP-OCRv6_det_small.onnx")
        r.cls_model_path = str(inside / "ch_ppocr_mobile_v2.0_cls_mobile.onnx")
        if kind == "arabic":
            r.rec_model_path = str(MODELS / "ocr-arabic" / "inference.onnx")
            r.rec_keys_path = str(Path(__file__).parent / "arabic-letters.txt")
        else:
            r.rec_model_path = str(inside / "PP-OCRv6_rec_small.onnx")
        if device != "cpu":
            # Lines of all lengths: without this the memory taken on the card doubles each time.
            r.rapidocr_params = {"EngineConfig.onnxruntime.cuda_ep_cfg.arena_extend_strategy": "kSameAsRequested", "EngineConfig.onnxruntime.cuda_ep_cfg.cudnn_conv_algo_search": "HEURISTIC"}
        o.ocr_options = r
    c = DocumentConverter(allowed_formats=[InputFormat.PDF], format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=o)})
    CONVERTERS[kind, device] = c
    return c


EYES = {}


def eyes(arabic):
    if arabic not in EYES:
        import logging

        import rapidocr

        inside = Path(rapidocr.__file__).parent / "models"
        logging.getLogger("RapidOCR").setLevel(logging.ERROR)
        o = {"Global.use_cls": False, "Det.model_path": str(inside / "PP-OCRv6_det_small.onnx"), "Cls.model_path": str(inside / "ch_ppocr_mobile_v2.0_cls_mobile.onnx")}
        if arabic:
            o.update({"Rec.model_path": str(MODELS / "ocr-arabic" / "inference.onnx"), "Rec.rec_keys_path": str(Path(__file__).parent / "arabic-letters.txt")})
        else:
            o["Rec.model_path"] = str(inside / "PP-OCRv6_rec_small.onnx")
        EYES[arabic] = rapidocr.RapidOCR(params=o)
    return EYES[arabic]


def lying(page, big=2000, only_side=False):
    """By how many degrees, clockwise, a page must be turned to be read: 0, 90, 180 or 270. None when nothing says it."""
    import numpy as np

    wide, high = page.get_size()
    im = page.render(scale=min(4.17, big / max(wide, high))).to_pil().convert("RGB")
    a = np.asarray(im)[:, :, ::-1]
    found = eyes(True)(a, use_det=True, use_cls=False, use_rec=False)
    if found.boxes is None:
        return None
    boxes = [(int(b[:, 0].min()), int(b[:, 1].min()), int(b[:, 0].max()), int(b[:, 1].max())) for b in found.boxes]
    # The long lines say if the page is on its side; a short word or a number says nothing.
    flat = sum(r - l for l, t, r, b in boxes if r - l > 2 * (b - t))
    tall = sum(b - t for l, t, r, b in boxes if b - t > 2 * (r - l))
    if max(flat, tall) < 60:
        return None
    side = tall > flat
    if only_side:
        return 90 if side else 0
    lines = [x for x in boxes if ((x[3] - x[1]) > 2 * (x[2] - x[0])) == side and max(x[2] - x[0], x[3] - x[1]) > 2 * min(x[2] - x[0], x[3] - x[1])]
    lines = sorted(lines, key=lambda x: -(x[2] - x[0]) * (x[3] - x[1]))[:60:3]
    # A line upside down is read badly: both ways are tried on some lines, in the two alphabets.
    ways = (90, 270) if side else (0, 180)
    sure = {w: 0.0 for w in ways}
    for l, t, r, b in lines:
        cell = a[max(0, t - 2) : b + 2, max(0, l - 2) : r + 2]
        seen = {}
        for w in ways:
            turned_cell = np.ascontiguousarray(np.rot90(cell, -w // 90))
            seen[w] = 0.0
            for arabic in (True, False):
                got = eyes(arabic)(turned_cell, use_det=False, use_cls=False, use_rec=True)
                if got.txts and re.search(r"\w", got.txts[0] or ""):
                    seen[w] = max(seen[w], float(got.scores[0]))
        if abs(seen[ways[0]] - seen[ways[1]]) > 0.03:
            sure[max(seen, key=seen.get)] += 1
        if abs(sure[ways[0]] - sure[ways[1]]) >= 6:
            break
    best = max(ways, key=sure.get)
    votes = sum(sure.values())
    return best if votes >= 2 and sure[best] >= 0.7 * votes else None


def upright(job):
    """How each of these pages lies."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(Path(job["upright"]).read_bytes())
    say(id=job.get("id"), turns={n: lying(pdf[n - 1]) for n in job["pages"] if 1 <= n <= len(pdf)}, done=True)


def letters(im, arabic):
    """The lines written in a picture: [(text, left, top, right, bottom, True)]."""
    r = eyes(arabic)(im[:, :, ::-1], use_cls=False)
    if r.boxes is None:
        return []
    out = []
    for b, t, sure in zip(r.boxes, r.txts, r.scores):
        t = clean(turned(t))
        if t and sure > 0.5 and re.search(r"\w", t):
            out.append((t, float(b[:, 0].min()), float(b[:, 1].min()), float(b[:, 0].max()), float(b[:, 1].max()), True))
    return out


def picture(item, box, page, sheet, folder, name, ocr, arabic):
    """The picture as a file, unless it is only a small ornament; what it is, and the data of a chart."""
    if not folder or box is None:
        return None
    import numpy as np

    wide, high = box.r - box.l, box.b - box.t
    if wide < 38 or high < 25:
        return None
    k = max(1.6, min(3.0, 1100 / wide, 1500 / high))
    full = sheet(k)
    im = full.crop((max(0, int(box.l * k)), max(0, int(box.t * k)), min(full.width, int(box.r * k + 1)), min(full.height, int(box.b * k + 1))))
    Path(folder).mkdir(parents=True, exist_ok=True)
    f = Path(folder) / f"{name}.png"
    im.save(f)
    out = {"file": str(f), "width": im.width, "height": im.height}
    c = getattr(getattr(item, "meta", None), "classification", None)
    if not c or not c.predictions:
        return out
    top = c.get_main_prediction()
    out["kind"], out["sure"] = top.class_name, round(float(top.confidence), 2)
    if top.confidence > 0.6 and top.class_name in ("logo", "icon", "signature", "stamp", "qr_code", "bar_code", "music", "photograph"):
        return out
    # The words of the file itself are exact; in a photo of a chart they are read.
    words = []
    if not ocr and page is not None and page.parsed_page is not None:
        h = page.size.height
        for cells, slanted in ((page.parsed_page.word_cells, False), (page.parsed_page.textline_cells, True)):
            for c in cells:
                # Arabic words are given as turned by 180°: they are not slanted.
                turn = abs((c.rect.angle * 57.29578 + 90) % 180 - 90)
                if (turn > 3) != slanted:
                    continue
                b = c.rect.to_bounding_box().to_top_left_origin(h)
                t = clean(c.text)
                # Some fonts say that their letters are half as high as they are.
                more = 0 if slanted else max(0, 1.5 * (b.r - b.l) / max(1, len(t)) - (b.b - b.t)) if len(t) > 1 else 0
                b.t, b.b = b.t - 0.75 * more, b.b + 0.25 * more
                if t and box.l - 2 <= (b.l + b.r) / 2 <= box.r + 2 and box.t - 2 <= (b.t + b.b) / 2 <= box.b + 2:
                    words.append((t, *[(v - o) * k for v, o in ((b.l, box.l), (b.t, box.t), (b.r, box.l), (b.b, box.t))], *((True,) if slanted else ())))
    a = np.asarray(im)
    drawn = len(words) >= 3
    if not drawn:
        words = letters(a, arabic)
    out["drawn"] = drawn
    out.update(FIGURES.read(a, words, top.class_name, ordered))
    return out


def frames(im, cells, nr, nc, covered):
    """Where each cell is, from ruled line to ruled line, also those where no text was seen.
    cells: {(row, col): (left, top, right, bottom, rows, cols)}, columns from the left. Gives the frames, and whether the rows and columns are those of the paper."""
    import numpy as np
    from PIL import ImageFilter

    gray = im.convert("L")
    W, H = gray.size
    # The paper is not white everywhere: dark is told from what is around.
    paper = gray.resize((max(1, W // 8), max(1, H // 8))).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(6)).resize((W, H))
    dark = np.asarray(gray, dtype=np.float32) < np.asarray(paper, dtype=np.float32) * 0.72
    single = {k: v for k, v in cells.items() if v[4] == v[5] == 1}

    def guess(r, c):
        if not (0 <= r < nr and 0 <= c < nc):
            return None
        if (r, c) in cells:
            return cells[r, c]
        row = min((k for k in single if k[0] == r), key=lambda k: abs(k[1] - c), default=None)
        col = min((k for k in single if k[1] == c), key=lambda k: abs(k[0] - r), default=None)
        return (single[col][0], single[row][1], single[col][2], single[row][3], 1, 1) if row and col else None

    def lines(a, b, t, z, down):
        """The ruled lines between a and b, all along t to z."""
        a, b, t, z = int(max(0, a)), int(min(W if down else H, b)), int(max(0, t)), int(min(H if down else W, z))
        if b - a < 2 or z - t < 6:
            return []
        part = dark[t:z, a:b] if down else dark[a:b, t:z].T
        # Paper that is not quite straight: the line moves by a few points.
        wide = part.copy()
        for k in (1, 2, 3):
            wide[:, k:] |= part[:, :-k]
            wide[:, :-k] |= part[:, k:]
        return [a + int(i) for i in np.nonzero(wide.mean(0) > 0.85)[0]]

    out, crossed = {}, 0
    for r in range(nr):
        for c in range(nc):
            b = None if (r, c) in covered else guess(r, c)
            if not b:
                continue
            l, t, x, z, hr, wc = b
            h, w = max(12, z - t), max(12, x - l)
            left, right, up, down = guess(r, c - 1), guess(r, c + wc), guess(r - 1, c), guess(r + hr, c)
            left = left if left and left[2] < l + w / 2 else None
            right = right if right and right[0] > x - w / 2 else None
            up = up if up and up[3] < t + h / 2 else None
            down = down if down and down[1] > z - h / 2 else None
            L, R = left[2] - 8 if left else l - 3 * h, right[0] + 8 if right else x + 3 * h
            T, B = up[3] - 6 if up else t - h, down[1] + 6 if down else z + h
            a, e, f, g = lines(L, l + 6, t, z, True), lines(x - 6, R, t, z, True), lines(T, t + 6, l, x, False), lines(z - 6, B, l, x, False)
            # The line itself stays in the frame: letters often touch it.
            box = [
                (a[-1] - 2) if a else (min(l, (L + l) / 2) if left else l - 8), (f[-1] - 2) if f else (min(t, (T + t) / 2) if up else t - 6),
                (e[0] + 2) if e else (max(x, (R + x) / 2) if right else x + 8), (g[0] + 2) if g else (max(z, (B + z) / 2) if down else z + 6),
            ]
            box = [int(max(0, box[0])), int(max(0, box[1])), int(min(W, box[2])), int(min(H, box[3]))]
            if box[2] - box[0] < 8 or box[3] - box[1] < 8:
                continue
            mid = (box[1] + box[3]) / 2
            if h > 30 and hr == 1 and lines(box[1] + h * 0.25, box[3] - h * 0.25, box[0] + 4, box[2] - 4, False) and mid:
                crossed += 1
            if (r, c) not in cells:
                ink = dark[box[1] + 8:box[3] - 8, box[0] + 8:box[2] - 8]
                # A speck or a crease is no text: an empty cell stays empty.
                if not ink.size or ink.sum() < max(60, ink.size * 0.006):
                    continue
            out[r, c] = box
    return out, crossed * 12 <= max(1, len(out))


def blocks_of(res, ocr, folder, looks, pdf, arabic, crops=False):
    from docling_core.types.doc import ContentLayer, DocItemLabel, ListItem, PictureItem, TableItem

    doc = res.document
    pages = {p.page_no: p for p in res.pages}
    words = {}
    out, n = [], 0
    sheets = {}

    def sheet(no):
        def at(k):
            if (no, k) not in sheets:
                sheets.clear()
                sheets[no, k] = pdf[no - 1].render(scale=k).to_pil().convert("RGB")
            return sheets[no, k]

        return at

    def crop(no, box, table=None, flipped=False):
        """The piece of a scan where this text or this table is: another model reads it again."""
        if not crops or not folder or box is None:
            return {}
        # A table is kept sharp: it is cut in pieces of the size the other model can use.
        most = max(2.0, min(4.0, 3000 / max(1, *pdf[no - 1].get_size())))
        k = min(most, 2.6) if table is None else most
        full = sheet(no)(most)
        if k < most:
            full = full.resize((round(full.width * k / most), round(full.height * k / most)), 1)
        edge = 4
        at = (max(0, int((box.l - edge) * k)), max(0, int((box.t - edge) * k)), min(full.width, int((box.r + edge) * k)), min(full.height, int((box.b + edge) * k)))
        if at[2] - at[0] < 8 or at[3] - at[1] < 8:
            return {}
        Path(folder).mkdir(parents=True, exist_ok=True)
        f = Path(folder) / f"c{no}_{len(out)}.png"
        # A table is measured by its points: it is never made larger here.
        im = full.crop(at)
        k2 = larger(*im.size) if table is None else 1
        (im.resize((round(im.width * k2), round(im.height * k2)), 3) if k2 > 1 else im).save(f)
        made = {"crop": str(f)}
        if table is not None:
            # Where each cell is on this piece: a figure that is not sure is looked at alone.
            seen, covered, nc = {}, set(), table.data.num_cols
            for c in table.data.table_cells:
                r, q = c.start_row_offset_idx, c.start_col_offset_idx
                covered |= {(r + i, q + j) for i in range(c.row_span) for j in range(c.col_span) if i or j}
                if c.bbox:
                    b = c.bbox.to_top_left_origin(pages[no].size.height)
                    seen[r, q] = (b.l * k - at[0], b.t * k - at[1], b.r * k - at[0], b.b * k - at[1], c.row_span, c.col_span)
            made["cells"] = [[r, q, *(round(v) for v in ((b[0] - 5 * k), (b[1] - 2.5 * k), (b[2] + 5 * k), (b[3] + 2.5 * k)))] for (r, q), b in seen.items()]
            try:
                found, made["grid"] = frames(full.crop(at), seen, table.data.num_rows, nc, covered)
                made["cells"] = [[r, q, *f] for (r, q), f in found.items()] or made["cells"]
            except Exception as e:
                made["grid"] = False
                sys.stderr.write(f"frames: {type(e).__name__}: {e}\n")
            if flipped:
                made["cells"] = [[r, nc - q - (seen[r, q][5] if (r, q) in seen else 1), *f] for r, q, *f in made["cells"]]
        return made

    for item, depth in doc.iterate_items(included_content_layers={ContentLayer.BODY, ContentLayer.FURNITURE}, traverse_pictures=False):
        prov = item.prov[0] if getattr(item, "prov", None) else None
        no = prov.page_no if prov else 0
        page = pages.get(no)
        height = page.size.height if page is not None and page.size else 0
        if page is not None and no not in words:
            words[no] = Words(page, ocr)
        box = prov.bbox.to_top_left_origin(height) if prov else None
        base = {"page": no, "box": [round(v, 1) for v in (box.l, box.t, box.r, box.b)] if box else None}
        if box is not None and not ocr and no in looks and not isinstance(item, PictureItem):
            base.update(looks[no].of(box))
        if isinstance(item, TableItem):
            rows, joined, heads, cols = grid_of(item, words.get(no), height, ocr)
            if not ocr and box is not None and not any(any(r) for r in rows):
                # The table is a photo in a page of text: its words are read.
                import numpy as np

                k = max(1.6, min(3.0, 1500 / max(1, box.r - box.l)))
                full = sheet(no)(k)
                got = letters(np.asarray(full.crop((int(box.l * k), int(box.t * k), int(box.r * k), int(box.b * k)))), arabic(no, words.get(no)))
                read = Words.__new__(Words)
                read.words = [(t, a / k + box.l, b / k + box.t, c / k + box.l, d / k + box.t) for t, a, b, c, d, _ in got]
                rows, joined, heads, cols = grid_of(item, read, height, True)
                if not any(any(r) for r in rows):
                    rows, joined, heads, cols = aligned(read.words), [], [0], None
                if not rows:
                    n += 1
                    p = picture(item, box, page, sheet(no), folder, f"p{no}_{n}", ocr, arabic(no, words.get(no)))
                    if p:
                        out.append({**base, "type": "picture", "kind": "table", "sure": 1, "words": [w[0] for w in read.words], **p})
                    continue
            if rows and any(any(r) for r in rows):
                out.append({**base, "type": "table", "rows": rows, "joined": joined, "heads": heads, "cols": cols, **(crop(no, box, item, from_right(rows)) if ocr else {})})
        elif isinstance(item, PictureItem):
            n += 1
            p = picture(item, box, page, sheet(no), folder, f"p{no}_{n}", ocr, arabic(no, words.get(no)))
            if p:
                out.append({**base, "type": "picture", **p})
        elif getattr(item, "text", None):
            t = clean(item.text)
            if box is not None and words.get(no):
                if ocr and AR.search(t):
                    t = words[no].inside(box) or turned(t)
                elif AR.search(t) and re.search(r"[A-Za-z()\[\]«»]", t):
                    t = words[no].inside(box) or t
                if ocr and words[no].size(box):
                    base["size"] = words[no].size(box)
            label = item.label
            kind = (
                "title" if label == DocItemLabel.TITLE
                else "heading" if label == DocItemLabel.SECTION_HEADER
                else "header" if label == DocItemLabel.PAGE_HEADER
                else "footer" if label == DocItemLabel.PAGE_FOOTER
                else "list" if isinstance(item, ListItem)
                else "caption" if label == DocItemLabel.CAPTION
                else "text"
            )
            b = {**base, "type": kind, "text": t}
            if kind == "list" and item.enumerated and item.marker:
                b["mark"] = clean(item.marker)
            if t:
                out.append({**b, **(crop(no, box) if ocr else {})})
    # The title of a chart, or the names on a map, were also given as texts of the page.
    for p in [b for b in out if b["type"] == "picture" and (b.get("chart") or (b.get("kind") or "").endswith(("_chart", "_map", "_plot")) and b["sure"] > 0.7)]:
        l, t, r, d = p["box"]
        inside = [b for b in out if b["type"] not in ("picture", "table") and b["page"] == p["page"] and b["box"] and l - 2 <= (b["box"][0] + b["box"][2]) / 2 <= r + 2 and t - 2 <= (b["box"][1] + b["box"][3]) / 2 <= d + 2]
        for b in inside:
            out.remove(b)
            if b["type"] in ("title", "heading") and p.get("chart") and not p["chart"]["title"]:
                p["chart"]["title"] = b["text"]
    return out


def hidden(page):
    """A scan whose maker put its own text behind the picture: that text is often wrong."""
    import pypdfium2.raw as raw

    wide, high = page.get_size()
    seen = secret = 0
    covered = 0.0
    for o in page.get_objects(max_depth=3):
        if o.type == raw.FPDF_PAGEOBJ_IMAGE:
            l, b, r, t = o.get_bounds()
            # Some scanners cut the page into strips.
            covered += max(0, min(r, wide) - max(l, 0)) * max(0, min(t, high) - max(b, 0)) / (wide * high)
            if covered > 0.8:
                # What was written before the picture is under it.
                secret += seen
                seen = 0
        elif o.type == raw.FPDF_PAGEOBJ_TEXT:
            if raw.FPDFTextObj_GetTextRenderMode(o.raw) == raw.FPDF_TEXTRENDERMODE_INVISIBLE:
                secret += 1
            else:
                seen += 1
    return covered > 0.8 and secret > 0 and seen <= secret * 0.1


def is_scan(page):
    # A page that is only a picture has no text of its own.
    return len(re.sub(r"\s", "", page.get_textpage().get_text_range() or "")) < 12 or hidden(page)


def tilt(im):
    """By how many degrees the lines of a page go up or down; 0 when it is straight or not clear."""
    import numpy as np
    from PIL import Image

    g = im.convert("L")
    g.thumbnail((900, 900))
    a = np.asarray(g, dtype=np.float32)
    paper = np.percentile(a, 80)
    ink = Image.fromarray(((a < paper - 45) * 255).astype(np.uint8))

    def sharp(d):
        rows = np.asarray(ink.rotate(d, resample=Image.BILINEAR), dtype=np.float32)[40:-40, 40:-40].sum(axis=1)
        return float(((rows[1:] - rows[:-1]) ** 2).sum())

    base = sharp(0)
    best = max(np.arange(-8, 8.1, 0.5), key=sharp)
    best = max(np.arange(best - 0.4, best + 0.41, 0.1), key=sharp)
    return float(best) if abs(best) >= 0.4 and abs(best) < 7.9 and sharp(best) > base * 1.15 else 0.0


def flattened(pdf, scans):
    """The same file with its scanned pages as straight pictures, without the text hidden in them; None when all are fine."""
    import pypdfium2 as pdfium

    new, changed = pdfium.PdfDocument.new(), False
    for n in range(1, len(pdf) + 1):
        page = pdf[n - 1]
        if n in scans:
            wide, high = page.get_size()
            # On its side: seen quickly on a small picture, then looked at well.
            side = (lying(page) or 0) if lying(page, 1000, True) else 0
            turn, secret = tilt(page.render(scale=900 / max(wide, high)).to_pil().rotate(-side, expand=True)), hidden(page)
            if turn or secret or side:
                im = page.render(scale=min(4.17, 3600 / max(wide, high))).to_pil().convert("RGB")
                dots = im.width / wide * 72
                if side:
                    im = im.rotate(-side, expand=True)
                if turn:
                    im = im.rotate(turn, resample=3, fillcolor=im.resize((1, 1), 4).getpixel((0, 0)))
                made = io.BytesIO()
                im.save(made, "PDF", resolution=dots, quality=93)
                new.import_pages(pdfium.PdfDocument(made.getvalue()))
                changed = True
                continue
        new.import_pages(pdf, pages=[n - 1])
    if not changed:
        return None
    out = io.BytesIO()
    new.save(out)
    return out.getvalue()


# PaddleOCR-VL enlarges a picture only up to 14112 points (server/darija.ts): the rest is done here.
BEFORE = 56448


def words_of(im):
    """A cell without the empty paper around its words: the model takes as long for the paper as for the words. The size of the letters does not change."""
    import numpy as np

    g = np.asarray(im.convert("L")).astype(int)
    h, w = g.shape
    if h < 24 or w < 24:
        return im
    ink = g < np.median(g) - 30
    # What is only at the edges is the frame. Letters that reach an edge come from further in: that side is kept whole.
    room, box = 12, []
    d = [min(8, max(3, n // 12)) for n in (h, w)]
    inner = ink[d[0]:h - d[0], d[1]:w - d[1]]
    for n, e, a in ((w, d[1], inner.any(axis=0)), (h, d[0], inner.any(axis=1))):
        at = np.nonzero(a)[0]
        if not len(at):
            return im
        box.append((max(0, at[0] + e - room), min(n, at[-1] + e + 1 + room)))
    (l, r), (t, b) = box
    return im.crop((int(l), int(t), int(r), int(b)))


def larger(w, h):
    """How many times a small piece is enlarged: small letters are read less well."""
    return max(1, (BEFORE / max(1, w * h)) ** 0.5)


def cut(job):
    """Small pieces of a picture, a little larger: one cell each."""
    from PIL import Image

    im = Image.open(job["cut"]).convert("RGB")
    for l, t, r, b, to, k in job["parts"]:
        p = im.crop((max(0, l), max(0, t), min(im.width, r), min(im.height, b))) if r else im
        k = k or max(1, min(3, 64 / max(1, p.height)))
        # As large as the whole piece was made before: only the empty paper is less.
        k *= larger(p.width * k, p.height * k)
        if job.get("cells"):
            p = words_of(p)
        p.resize((max(28, round(p.width * k)), max(28, round(p.height * k))), 3).save(to)
    say(id=job.get("id"), done=True)


def scans(job):
    """Which pages are scans: quick, nothing is read."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(Path(job["scans"]).read_bytes())
    say(id=job.get("id"), scans=[n for n in range(1, len(pdf) + 1) if is_scan(pdf[n - 1])], done=True)


def as_pdf(job):
    """A photo or a scan saved as a picture: one page of a PDF, the right way up."""
    from PIL import Image, ImageOps

    im = Image.open(io.BytesIO(Path(job["path"]).read_bytes()))
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        paper = Image.new("RGBA", im.size, "white")
        im = Image.alpha_composite(paper, im)
    im = im.convert("RGB")
    im.thumbnail((4000, 4000))
    made = io.BytesIO()
    # The size of a sheet of paper, whatever the camera says.
    im.save(made, "PDF", resolution=max(im.size) / 842 * 72, quality=95)
    Path(job["to"]).write_bytes(made.getvalue())
    say(id=job["id"], done=True)


def run(job):
    import pypdfium2 as pdfium
    from docling.datamodel.base_models import ConversionStatus, DocumentStream

    t0, path, device = time.time(), job["path"], job.get("device") or "cpu"
    # Opened by Python and given as bytes: the libraries in C do not all accept a name with accents or in Arabic.
    data = Path(path).read_bytes()
    pdf = pdfium.PdfDocument(data)
    try:
        total = len(pdf)
        todo = [n for n in (job.get("pages") or range(1, total + 1)) if 1 <= n <= total]
        scan = {n: is_scan(pdf[n - 1]) for n in todo}
        size = {n: [round(v, 1) for v in pdf[n - 1].get_size()] for n in todo}
        say(id=job["id"], total=total, todo=len(todo))
        ocr = job.get("ocr")
        if any(scan.values()):
            better = flattened(pdf, {n for n in todo if scan[n]})
            if better:
                pdf.close()
                data = better
                pdf = pdfium.PdfDocument(data)
                size = {n: [round(v, 1) for v in pdf[n - 1].get_size()] for n in todo}
        while todo:
            group = [todo.pop(0)]
            while todo and len(group) < GROUP and todo[0] == group[-1] + 1 and scan[todo[0]] == scan[group[0]]:
                group.append(todo.pop(0))
            at, end, blocks = group[0], group[-1], []
            looks = {} if scan[at] else {n: Look(pdf, n) for n in group}
            kinds = [ocr or "arabic"] if scan[at] else ["text"]
            while kinds:
                kind = kinds.pop()
                def read():
                    return converter(kind, device).convert(DocumentStream(name="file.pdf", stream=io.BytesIO(data)), page_range=(at, end), raises_on_error=False)

                if device == "cpu":
                    res = read()
                else:
                    try:
                        res = read()
                        why = "" if res.status == ConversionStatus.SUCCESS else "; ".join(e.error_message for e in res.errors) or str(res.status)
                    except Exception as e:
                        why = f"{type(e).__name__}: {e}"
                    if why:
                        # The memory of the card, or something it cannot do: the processor reads these pages and the next ones.
                        device = "cpu"
                        leave_card()
                        say(id=job["id"], left=why[:200])
                        res = read()
                if res.status == ConversionStatus.FAILURE:
                    # Not kept as an empty page: the quick reader reads it.
                    raise RuntimeError("; ".join(e.error_message for e in res.errors)[:300] or "the pages could not be read")
                blocks = blocks_of(res, kind != "text", job.get("folder"), looks, pdf, lambda no, w: kind == "arabic" if kind != "text" else bool(w and sum(1 for x in w.words if AR.search(x[0])) * 3 > len(w.words)), scan[at] and bool(job.get("crops"))) if res.document else []
                if kind == "arabic" and not ocr:
                    all_text = " ".join(b.get("text") or " ".join(map(" ".join, b.get("rows", []))) for b in blocks)
                    latin = len(re.findall(r"[A-Za-zÀ-ÿ]", all_text))
                    if AR.search(all_text) or latin:
                        # No Arabic in these pages: the model of the Latin letters reads French accents better.
                        ocr = "arabic" if len(AR.findall(all_text)) * 5 > latin else "latin"
                    if ocr == "latin":
                        kinds.append("latin")
            pages = [{"page": n, "size": size[n], "scan": scan[n], "v": 2, "blocks": [{k: v for k, v in b.items() if k != "page"} for b in blocks if b["page"] == n]} for n in group]
            say(id=job["id"], pages=pages)
        say(id=job["id"], done=True, seconds=round(time.time() - t0, 1), held=held())
    finally:
        pdf.close()


def held():
    """What the models really took on the card (MiB): 0 when nothing was computed there."""
    if not CARD or "torch" not in sys.modules:
        return 0
    import torch

    if not torch.cuda.is_available():
        return 0
    most = torch.cuda.max_memory_allocated() // 1048576
    torch.cuda.reset_peak_memory_stats()
    return most


def leave_card():
    """The memory of the card is for the others."""
    import gc

    for k in [k for k in CONVERTERS if k[1] != "cpu"]:
        del CONVERTERS[k]
    gc.collect()
    if CARD and "torch" in sys.modules:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()


def warm():
    """What takes long to load, before the first file."""
    if CARD:
        import torch  # noqa: F401
    import docling.document_converter  # noqa: F401
    import docling.models.stages.layout.layout_object_detection_model  # noqa: F401
    import rapidocr  # noqa: F401

    if not CARD:
        from docling.datamodel.base_models import InputFormat

        converter("text").initialize_pipeline(InputFormat.PDF)


def try_card():
    """Do both libraries really compute on the card?"""
    import torch

    if not torch.cuda.is_available():
        return {"good": False, "why": "PyTorch does not see the card: update the driver of NVIDIA"}
    a = torch.rand(256, 256, device="cuda")
    if not torch.allclose((a @ a).cpu(), a.cpu() @ a.cpu(), rtol=1e-2):
        return {"good": False, "why": "the card computes wrongly"}
    import onnxruntime
    import rapidocr

    s = onnxruntime.InferenceSession(str(Path(rapidocr.__file__).parent / "models" / "ch_ppocr_mobile_v2.0_cls_mobile.onnx"), providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
    words = "CUDAExecutionProvider" in s.get_providers()
    return {"good": True, "why": "" if words else "the layout and the tables are on the card, the letters of scans on the processor", "name": torch.cuda.get_device_name(0)}


def main():
    if "--card" in sys.argv:
        return say(**try_card())
    if "--check" in sys.argv:
        for kind in ("text", "arabic"):
            from docling.datamodel.base_models import InputFormat

            converter(kind).initialize_pipeline(InputFormat.PDF)
        return
    if "--once" in sys.argv:
        # Quick work, without Docling and its memory.
        job = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        return (cut if job.get("cut") else upright if job.get("upright") else scans)(job)
    say(ready=True)
    # Bytes, not text: Windows would read "réunion.pdf" with its own code page (python -I does not look at PYTHONUTF8).
    for line in sys.stdin.buffer:
        if not line.strip():
            continue
        job = json.loads(line.decode("utf-8"))
        if job.get("warm") or job.get("free"):
            try:
                warm() if job.get("warm") else leave_card()
            except Exception:  # said with the first file
                pass
            if job.get("free"):
                say(id=job["id"], done=True)
            continue
        try:
            (as_pdf if job.get("to") else run)(job)
        except BaseException as e:
            say(id=job.get("id"), error=f"{type(e).__name__}: {e}"[:400])
            if isinstance(e, (MemoryError, KeyboardInterrupt)):
                raise


main()
