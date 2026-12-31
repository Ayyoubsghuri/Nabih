"""A table whose lines are drawn: its rows and columns are read from the lines, in a few milliseconds.

The model of Docling takes seconds for each table. It is asked only when the lines do not say everything: a missing side,
a line that stops half way, several rows of text in one frame.
"""
import numpy as np


def runs(mask, least):
    """The pixels that belong to a run of at least `least` pixels, along the rows."""
    h, w = mask.shape
    if w < least:
        return np.zeros_like(mask)
    pad = np.zeros((h, 1), dtype=np.int8)
    d = np.diff(np.concatenate([pad, mask.astype(np.int8), pad], axis=1), axis=1)
    ys, a = np.nonzero(d == 1)
    _, z = np.nonzero(d == -1)
    long = z - a >= least
    mark = np.zeros((h, w + 1), dtype=np.int32)
    np.add.at(mark, (ys[long], a[long]), 1)
    np.add.at(mark, (ys[long], z[long]), -1)
    return np.cumsum(mark, axis=1)[:, :w] > 0


def drawn(g, least):
    """Horizontal lines: thin and darker (or lighter) than both sides, or the side of a filled row."""
    p = np.pad(g, ((4, 4), (0, 0)), mode="edge")
    up, down, near, far = p[:-8], p[8:], p[2:-6], p[6:-2]
    a, b = g - up, g - down
    line = ((a < -22) & (b < -22)) | ((a > 22) & (b > 22))
    side = np.abs(near - far) > 22
    # A scan has holes of one or two pixels in its lines.
    out = []
    for m in (line, side):
        q = np.pad(m, ((0, 0), (1, 1)))
        out.append(runs(q[:, 1:-1] | (q[:, :-2] & q[:, 2:]), least))
    return out[0] | out[1]


def places(mask, share):
    """Where lines cross at least this share of the table: the middle of each."""
    full = np.maximum.reduce([mask, np.roll(mask, 1, 0), np.roll(mask, -1, 0)]).mean(axis=1)
    at = np.nonzero(full >= share)[0]
    if not len(at):
        return []
    groups = np.split(at, np.nonzero(np.diff(at) > 4)[0] + 1)
    # Thicker than a line: a filled place, a picture.
    return [int(round((q[0] + q[-1]) / 2)) for q in groups] if all(q[-1] - q[0] < 16 for q in groups) else []


def covered(mask, y, a, b):
    """How much of the way from a to b has the line of y."""
    s = mask[max(0, y - 4) : y + 5, a + 3 : max(a + 4, b - 2)]
    return float(s.any(axis=0).mean()) if s.size else 0.0


def structure(image, box, tokens):
    """The cells of the table in this box: [(row, column, rows, columns, text, place or None)], rows, columns, rows of names. None: ask the model."""
    H, W = image.shape[:2]
    x0, y0, x1, y1 = max(0, int(box[0]) - 10), max(0, int(box[1]) - 10), min(W, int(box[2]) + 10), min(H, int(box[3]) + 10)
    g = image[y0:y1, x0:x1].astype(np.float32)
    g = g.mean(axis=2) if g.ndim == 3 else g
    if g.shape[0] < 40 or g.shape[1] < 60:
        return None
    flat = drawn(g, 30)
    ys = places(flat, 0.35)
    if len(ys) < 3:
        return None
    top, bottom = ys[0], ys[-1]
    # A letter is tall too: a line between two columns goes along most of a row.
    up = drawn(g.T, max(14, int(min(b - a for a, b in zip(ys, ys[1:])) * 0.7)))
    xs = places(up[:, top : bottom + 1], 0.35)
    if len(xs) < 3 or min(b - a for a, b in zip(xs, xs[1:])) < 12 or min(b - a for a, b in zip(ys, ys[1:])) < 12:
        return None
    left, right, nr, nc = xs[0], xs[-1], len(ys) - 1, len(xs) - 1
    # All its sides are drawn.
    if min(covered(flat, top, left, right), covered(flat, bottom, left, right), covered(up, left, top, bottom), covered(up, right, top, bottom)) < 0.9:
        return None
    words = []
    for t in tokens:
        b = t["bbox"]
        l, t0, r, z = b["l"] - x0, b["t"] - y0, b["r"] - x0, b["b"] - y0
        x, y = (l + r) / 2, (t0 + z) / 2
        if not (left <= x <= right and top <= y <= bottom):
            # A column without a line at its side, a title: the lines do not hold all the table.
            return None
        words.append((int(np.searchsorted(ys, y, "right")) - 1, int(np.searchsorted(xs, x, "right")) - 1, l, t0, r, z, t["text"]))
    if not words:
        return None
    words = [(min(w[0], nr - 1), min(w[1], nc - 1), *w[2:]) for w in words]
    # Two frames without a line between them are one cell.
    root = {(r, c): (r, c) for r in range(nr) for c in range(nc)}

    def of(k):
        while root[k] != k:
            k = root[k]
        return k

    for r in range(nr):
        for c in range(nc):
            for k, share in (((r, c + 1), covered(up, xs[c + 1], ys[r], ys[r + 1]) if c + 1 < nc else 1), ((r + 1, c), covered(flat, ys[r + 1], xs[c], xs[c + 1]) if r + 1 < nr else 1)):
                if share >= 0.85:
                    continue
                if share > 0.3:
                    return None
                a, b = of((r, c)), of(k)
                if a != b:
                    root[max(a, b)] = min(a, b)
    groups = {}
    for k in root:
        groups.setdefault(of(k), []).append(k)
    held = {}
    for w in words:
        held.setdefault(of((w[0], w[1])), []).append(w)
    out, lines_in, many = [], {}, 0
    for (r, c), all_ in sorted(groups.items()):
        h, n = max(k[0] for k in all_) - r + 1, max(k[1] for k in all_) - c + 1
        if len(all_) != h * n:
            return None
        l, t, e, z = xs[c], ys[r], xs[c + n], ys[r + h]
        inside = held.get((r, c), [])
        tall = sorted(w[5] - w[3] for w in inside)[len(inside) // 2] if inside else 0
        # The names of several columns, or the values of several rows, without a line between them.
        for cut in range(c + 1, c + n):
            a, b = [w[4] for w in inside if w[1] < cut], [w[2] for w in inside if w[1] >= cut]
            if a and b and min(b) - max(a) > 1.4 * tall:
                return None
        for cut in range(r + 1, r + h):
            a, b = [w[5] for w in inside if w[0] < cut], [w[3] for w in inside if w[0] >= cut]
            if a and b and min(b) - max(a) > 1.2 * tall:
                return None
        # A line inside a frame, that the others of its column or row do not have.
        if z - t > 24 and e - l > 24 and (flat[t + 8 : z - 7, l + 5 : e - 4].mean(axis=1).max() > 0.9 or up[l + 8 : e - 7, t + 5 : z - 4].mean(axis=1).max() > 0.9):
            return None
        rows = []
        for w in sorted(inside, key=lambda w: w[3] + w[5]):
            y = (w[3] + w[5]) / 2
            if rows and abs(rows[-1][0] - y) < 0.6 * max(tall, 1):
                rows[-1][1].append(w)
            else:
                rows.append([y, [w]])
        # Text all along a frame of several rows: more likely rows without lines between them than one long text.
        if h > 1 and len(rows) > 1 and max(w[5] for w in inside) - min(w[3] for w in inside) > 0.5 * (z - t):
            return None
        if inside and h == n == 1:
            lines_in.setdefault(r, []).append([q[0] for q in rows])
        text = " ".join(w[6] for q in rows for w in sorted(q[1], key=lambda w: w[2]))
        place = (min(w[2] for w in inside) + x0, min(w[3] for w in inside) + y0, max(w[4] for w in inside) + x0, max(w[5] for w in inside) + y0) if inside else None
        out.append((r, c, h, n, text, place))
    # Several rows of the table in one frame: the same lines of text side by side.
    for r, cells in lines_in.items():
        some = [q for q in cells if len(q) > 1]
        same = max((sum(1 for o in some if len(o) == len(q) and all(abs(a - b) < 6 for a, b in zip(o, q))) for q in some), default=0)
        if same >= 2 and (len(some[0]) > 2 or same >= 3) and same * 2 >= len(cells):
            return None
    # The names of the columns: the first row, and the ones that its joined cells hold.
    first = [q for q in out if q[0] == 0]
    heads = max(q[2] for q in first)
    if heads == 1 and any(1 < q[3] for q in first) and nr > 2:
        heads = 2
    if heads >= nr:
        heads = 1
    return out, nr, nc, heads


def install():
    """Before the model of Docling: the lines."""
    from docling_ibm_models.tableformer.data_management.tf_predictor import TFPredictor

    model = TFPredictor.multi_table_predict
    if getattr(model, "ruled", False):
        return

    def predict(self, page, boxes, *a, **k):
        out = []
        for box in boxes:
            try:
                got = structure(page["image"], box, page["tokens"])
            except Exception:
                got = None
            if not got:
                out += model(self, page, [box], *a, **k)
                continue
            cells, nr, nc, heads = got
            out.append({
                "tf_responses": [{
                    "bbox": {"l": p[0], "t": p[1], "r": p[2], "b": p[3], "coord_origin": "TOPLEFT"} if p else None,
                    "text": text, "row_span": h, "col_span": n, "start_row_offset_idx": r, "end_row_offset_idx": r + h,
                    "start_col_offset_idx": c, "end_col_offset_idx": c + n, "column_header": r < heads, "row_header": False, "row_section": False,
                } for r, c, h, n, text, p in cells],
                "predict_details": {"num_rows": nr, "num_cols": nc},
            })
        return out

    predict.ruled = True
    TFPredictor.multi_table_predict = predict
