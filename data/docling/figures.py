"""Reads the charts of a page by measuring them, without any model: bars against their axis, slices by
their share of the disc, lines at the place of each label.

img: the picture (RGB, numpy). words: [(text, left, top, right, bottom)] in the pixels of the picture; a sixth value says that it is a whole line.
What cannot be measured with certainty is not returned: another reader may read it.
"""
import math
import re

import cv2
import numpy as np

NUM = re.compile(r"^[-+−]?\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d+)?$|^[-+−]?\d+(?:[.,]\d+)?$")
UNIT = re.compile(r"\s*(?:%|٪|MDH|KDH|DHS?|MAD|km²|km2|km|ha|hab\.?|M|K|k|درهم|نسمة|هكتار)$")


def number(t):
    """ "128 400", "128,400", "23,4 %" → a number, or None."""
    t = t.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩٫", "0123456789.")).strip().strip("()")
    t = UNIT.sub("", t).strip()
    if not NUM.match(t):
        return None
    t = t.replace("−", "-")
    if re.match(r"^[-+]?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?$", t):
        t = re.sub(r"[ \u00a0\u202f]", "", t).replace(",", ".")
    elif re.match(r"^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$", t):
        t = t.replace(",", "")
    elif re.match(r"^[-+]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$", t) and (t.count(".") > 1 or "," in t):
        t = t.replace(".", "").replace(",", ".")
    else:
        t = t.replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return None


def near(a, b):
    return a if a > b else b


def phrases(words, join):
    """The words that are written together: "Service" + "Archives", "128" + "400"."""
    left = sorted(words, key=lambda w: (round((w[2] + w[4]) / 2), w[1]))
    out = []
    while left:
        run = [left.pop(0)]
        # A turned label, or a line read in one piece, is one label.
        grown = len(run[0]) < 6
        while grown:
            grown = False
            r = [min(w[1] for w in run), min(w[2] for w in run), max(w[3] for w in run), max(w[4] for w in run)]
            tall = sorted(w[4] - w[2] for w in run)[len(run) // 2]
            for i, w in enumerate(left):
                if len(w) > 5:
                    continue
                gap = max(w[1] - r[2], r[0] - w[3])
                over = min(r[3], w[4]) - max(r[1], w[2])
                # Some fonts give words half as high as they are: the width of a letter counts as well.
                letter = (w[3] - w[1]) / max(1, len(w[0])) if number(w[0]) is None else 0
                if -0.6 * tall < gap < max(0.62 * tall, 0.75 * letter) and over > 0.45 * min(tall, w[4] - w[2]) and max(tall, w[4] - w[2]) < 1.9 * min(tall, w[4] - w[2]):
                    # Two numbers side by side are two numbers, unless they are the parts of one: "128 400".
                    a, b = number(run[-1][0]), number(w[0])
                    if a is not None and b is not None and not (re.match(r"^\d{3}$", w[0]) and gap < 0.4 * tall and w[1] > r[0]):
                        continue
                    run.append(left.pop(i))
                    grown = True
                    break
        out.append((join([(w[0], w[1], w[3]) for w in run]), min(w[1] for w in run), min(w[2] for w in run), max(w[3] for w in run), max(w[4] for w in run)))
    return out


def flats(img):
    """The flat colours of the picture and where they are: [(colour, mask, pixels)], the ground and the inks left out."""
    h, w = img.shape[:2]
    small = (img.astype(np.int32) // 8) * 8 + 4
    code = small[..., 0] << 16 | small[..., 1] << 8 | small[..., 2]
    values, counts = np.unique(code, return_counts=True)
    order = np.argsort(-counts)
    groups = []
    for i in order[:400]:
        if counts[i] < h * w * 0.00012:
            break
        v = int(values[i])
        c = np.array([v >> 16 & 255, v >> 8 & 255, v & 255])
        for g in groups:
            if np.abs(g[0] - c).max() <= 12:
                g[1].append(v)
                g[2] += int(counts[i])
                break
        else:
            groups.append([c, [v], int(counts[i])])
    border = np.concatenate([img[0], img[-1], img[:, 0], img[:, -1]])
    ground = np.median(border, axis=0)
    out = []
    for c, codes, n in groups:
        light, dark = int(c.min()), int(c.max())
        if np.abs(c - ground).max() < 14 or light > 244 or dark < 60 or (dark - light < 14 and (light > 225 or n < h * w * 0.004)):
            continue
        out.append((tuple(int(x) for x in c), np.isin(code, codes).astype(np.uint8), n))
    return out


def boxes(mask, least=6):
    n, _, st, mid = cv2.connectedComponentsWithStats(mask, connectivity=4)
    return [(int(s[0]), int(s[1]), int(s[0] + s[2]), int(s[1] + s[3]), int(s[4])) for s in st[1:] if s[4] >= least]


def fit(points):
    """The scale of an axis from [(place, value)]: at least three marks on one straight line."""
    points = sorted(set(points))
    if len(points) < 3:
        return None
    best = None
    for i in range(len(points)):
        for j in range(i + 1, len(points)):
            (a, va), (b, vb) = points[i], points[j]
            if a == b or va == vb:
                continue
            k = (vb - va) / (b - a)
            m = va - k * a
            good = [(p, v) for p, v in points if abs((v - m) / k - p) < 3]
            if best is None or len(good) > len(best):
                best = good
    if not best or len(best) < 3 or len({v for _, v in best}) < 3:
        return None
    k, m = np.polyfit([p for p, _ in best], [v for _, v in best], 1)
    if any(abs(k * p + m - v) > abs(k) * 3 for p, v in best):
        return None
    return float(k), float(m), best


def on_marks(img, scale, left, right):
    """The small marks of the axis are more exact than the middle of its figures: the scale is moved onto them."""
    k, m, pts = scale
    h, w = img.shape[:2]
    a, b = max(0, int(left)), min(w, int(right))
    if b - a < 4:
        return scale
    strip = img[:, a:b].astype(np.int32)
    ground = np.median(strip.reshape(-1, 3), axis=0)
    ink = np.abs(strip - ground).max(axis=2) > 40
    # The line of the axis itself goes from the top to the bottom.
    dark = ink[:, ink.mean(axis=0) < 0.5].sum(axis=1) >= 3
    best = (0, 99, 0)
    for d in range(-5, 6):
        hit = sum(1 for p, _ in pts if 0 <= int(p) + d < h and dark[int(p) + d])
        best = max(best, (hit, -abs(d), d))
    if best[0] < max(3, 0.7 * len(pts)):
        return scale
    moved = []
    for p, v in pts:
        rows = [y for y in range(int(p) + best[2] - 1, int(p) + best[2] + 2) if 0 <= y < h and dark[y]]
        if rows:
            moved.append((sum(rows) / len(rows) + 0.5, v))
    return fit(moved) or scale


def axis_y(words, x0, x1):
    """The numbers written one above the other at the left or at the right of the plot."""
    n = [(w, number(w[0])) for w in words]
    n = [(w, v) for w, v in n if v is not None]
    best = None
    for side in ("l", "r"):
        got = [(w, v) for w, v in n if (w[3] <= x0 + 4 if side == "l" else w[1] >= x1 - 4)]
        for w, _ in got:
            line = [(u, v) for u, v in got if abs(u[3] - w[3]) < 5 or abs(u[1] - w[1]) < 5]
            f = fit([((u[2] + u[4]) / 2, v) for u, v in line])
            if f and f[0] < 0 and (best is None or len(f[2]) > len(best[2])):
                best = f
    return best


def axis_x(words, y0, y1):
    n = [(w, number(w[0])) for w in words]
    n = [(w, v) for w, v in n if v is not None]
    best = None
    for w, _ in n:
        if w[2] < y1 - 4 and w[4] > y0 + 4:
            continue
        line = [(u, v) for u, v in n if abs((u[2] + u[4]) / 2 - (w[2] + w[4]) / 2) < 5]
        f = fit([((u[1] + u[3]) / 2, v) for u, v in line])
        if f and (best is None or len(f[2]) > len(best[2])):
            best = f
    return best


def legend(words, spots, used):
    """The names of the colours: a small mark of the colour, then its name on the same line."""
    out = {}
    for c, b in spots:
        w, h = b[2] - b[0], b[3] - b[1]
        y = (b[1] + b[3]) / 2
        best = None
        for t in words:
            if t in used or number(t[0]) is not None and not re.match(r"^(19|20)\d\d$", t[0]):
                continue
            tall = t[4] - t[2]
            if not (t[2] - 2 <= y <= t[4] + 2) or h > 2.4 * tall or w > 6 * tall:
                continue
            gap = t[1] - b[2] if t[1] >= b[2] - 2 else b[0] - t[3] if t[3] <= b[0] + 2 else 99999
            if gap < 2.2 * tall and (best is None or gap < best[0]):
                best = (gap, t)
        if best and c not in out:
            out[c] = best[1]
    return out


def tidy(v, step):
    """A measured value with no more figures than the measure has."""
    if not v or not step:
        return v
    p = 10 ** round(math.log10(abs(step)))
    v = round(v / p) * p
    return int(round(v)) if p >= 1 else round(v, max(0, -int(math.log10(p))))


def title_of(words, top, x0, x1, used):
    """What is written above the plot, in its middle."""
    up = [w for w in words if w not in used and number(w[0]) is None and w[4] <= top + 3 and len(w[0]) > 5]
    up = [w for w in up if x0 - 60 < (w[1] + w[3]) / 2 < x1 + 60]
    return max(up, key=lambda w: (w[4] - w[2]) * min(len(w[0]), 40))[0] if up else ""


def bars(img, words, flat):
    h, w = img.shape[:2]
    rects = []
    for c, m, _ in flat:
        for b in boxes(m, 12):
            bw, bh = b[2] - b[0], b[3] - b[1]
            # A figure written inside a bar makes a hole in it.
            if bw < 3 or bh < 2 or b[4] < bw * bh * 0.6 or bw * bh > w * h * 0.45:
                continue
            rects.append((c, b))
    best = None
    for lying in (False, True):
        a, z = (1, 3) if not lying else (0, 2)  # along the bar
        p, q = (0, 2) if not lying else (1, 3)  # across it
        for _, r in rects:
            for base in (r[z], r[a]):
                same = [(c, b) for c, b in rects if (abs(b[z] - base) <= 2 or abs(b[a] - base) <= 2) and abs((b[q] - b[p]) - (r[q] - r[p])) <= max(2, 0.12 * (r[q] - r[p]))]
                if len(same) >= 2 and max(b[z] - b[a] for _, b in same) > 14 and (best is None or len(same) > len(best[2])):
                    best = (lying, base, same)
    if not best:
        return None
    lying, base, same = best
    a, z, p, q = (0, 2, 1, 3) if lying else (1, 3, 0, 2)
    wide = same[0][1][q] - same[0][1][p]
    # The parts of a stacked bar: on top of another, with the same width.
    ends = {(b[p], b[a]) for _, b in same}
    parts = list(same)
    grown = True
    while grown:
        grown = False
        for c, b in rects:
            if (c, b) in parts or abs((b[q] - b[p]) - wide) > max(2, 0.12 * wide):
                continue
            if any(abs(b[p] - x[p]) <= 2 and (abs(b[z] - x[a]) <= 2 or abs(b[a] - x[z]) <= 2) for _, x in parts):
                parts.append((c, b))
                grown = True
    stacked = len(parts) > len(same)
    left_out = [b for c, b in rects if (c, b) not in parts and abs((b[q] - b[p]) - wide) <= max(2, 0.12 * wide) and b[z] - b[a] > 8 and max(c) - min(c) > 40 and b[4] > (b[2] - b[0]) * (b[3] - b[1]) * 0.8]
    if left_out and wide > 16:
        return None
    x0, x1 = min(b[0] for _, b in parts), max(b[2] for _, b in parts)
    y0, y1 = min(b[1] for _, b in parts), max(b[3] for _, b in parts)
    scale = (axis_x(words, y0, y1) if lying else axis_y(words, x0, x1))
    marks = set()
    if scale:
        on = {round(pp, 1) for pp, _ in scale[2]}
        marks = {t for t in words if number(t[0]) is not None and round(((t[1] + t[3]) if lying else (t[2] + t[4])) / 2, 1) in on and not (t[p + 1] >= min(b[p] for _, b in parts) - 2 and t[q + 1] <= max(b[q] for _, b in parts) + 2)}
    size = lambda b: b[z] - b[a]
    sign = lambda b: (1 if abs(b[a] - base) <= 2 else -1) if lying else (1 if abs(b[z] - base) <= 2 else -1)
    measured = [abs(scale[0]) * size(b) * (1 if stacked else sign(b)) for _, b in parts] if scale else [None] * len(parts)
    # The figure written on each bar.
    printed, taken = [], set()
    tall = sorted(t[4] - t[2] for t in words)[len(words) // 2] if words else 10
    for c, b in parts:
        cand = []
        for t in words:
            v = number(t[0])
            if v is None or t in marks or t in taken:
                continue
            tx, ty = (t[1] + t[3]) / 2, (t[2] + t[4]) / 2
            mid = (b[p] + b[q]) / 2
            if abs((ty if lying else tx) - mid) > max(0.62 * wide, 0.6 * tall):
                continue
            inside = b[0] - 2 <= tx <= b[2] + 2 and b[1] - 2 <= ty <= b[3] + 2
            end = b[2] if lying else b[1]
            gap = (t[1] - end) if lying else (end - t[4])
            if inside or -0.6 * tall < gap < 1.6 * tall:
                cand.append((0 if inside else 1 + abs(gap), t, v))
        if cand:
            _, t, v = min(cand)
            taken.add(t)
            printed.append(v)
        else:
            printed.append(None)
    values, exact = measured, False
    if all(v is not None for v in printed):
        # Written on every bar: they must say what the bars show.
        if scale:
            top = max(abs(v) for v in measured) or 1
            ok = all(abs(v - m) <= top * 0.05 for v, m in zip(printed, measured))
        else:
            r = [abs(v) / size(b) for v, (_, b) in zip(printed, parts) if size(b) > 8]
            ok = len(r) > 0 and max(r) <= min(r) * 1.25 + 1e-9
        if ok:
            values, exact = printed, True
    elif scale:
        top = max(abs(v) for v in measured) or 1
        if any(v is not None and abs(v - m) > top * 0.05 for v, m in zip(printed, measured)):
            taken = set()
        values = [v if v is not None and taken else tidy(m, abs(scale[0])) for v, m in zip(printed, measured)]
    if any(v is None for v in values):
        return None
    # The names of the bars.
    used = marks | taken
    centres = sorted({round((b[p] + b[q]) / 2) for _, b in parts})
    centres = [c for i, c in enumerate(centres) if i == 0 or c - centres[i - 1] > 3]
    if lying:
        side = [t for t in words if t not in used and (t[3] <= x0 + 4 or t[1] >= x1 - 4) and y0 - wide < (t[2] + t[4]) / 2 < y1 + wide]
        left, right = [t for t in side if t[3] <= x0 + 4], [t for t in side if t[1] >= x1 - 4]
        names = left if len(left) >= len(right) else right
        names = sorted(names, key=lambda t: t[2] + t[4])
        place = lambda t: (t[2] + t[4]) / 2
    else:
        under = [t for t in words if t not in used and (t[2] + t[4]) / 2 > max(y1, base) - 2 and x0 - 2 * wide < (t[1] + t[3]) / 2 < x1 + 2 * wide]
        if not under:
            return None
        first = min(t[2] for t in under)
        # Names on one line, or turned: they begin at about the same height.
        names = sorted([t for t in under if t[2] < first + 2.2 * tall], key=lambda t: t[1] + t[3])
        # A name on two lines.
        more = [t for t in under if t not in names and t[2] < first + 4.5 * tall]
        for i, t in enumerate(names):
            for u in more:
                if abs((u[1] + u[3]) / 2 - (t[1] + t[3]) / 2) < 0.5 * (t[3] - t[1]) and 0 <= u[2] - t[4] < tall:
                    names[i] = (f"{t[0]} {u[0]}", min(t[1], u[1]), t[2], max(t[3], u[3]), u[4])
        place = lambda t: (t[1] + t[3]) / 2
    colours = []
    for c, _ in sorted(parts, key=lambda x: x[1][p]):
        if c not in colours:
            colours.append(c)
    spots = [(c, b) for c, b in rects if (c, b) not in parts]
    known = legend(words, spots, used)
    # Several series: as many bars of each colour, side by side or one on the other.
    per = [sum(1 for c, _ in parts if c == k) for k in colours]
    several = len(colours) > 1 and (stacked or (len(set(per)) == 1 and per[0] > 1) or len([k for k in colours if k in known]) == len(colours)) and len(names) < len(centres) + (1 if stacked else 0)
    if stacked and len(colours) > 1:
        several = True
    groups = len(centres) if (stacked or not several) else max(per)
    names = [t for t in names if t not in known.values()]
    if len(names) > groups:
        # The title of the axis is under the names; what is far from every bar is not a name.
        names = sorted(sorted(names, key=lambda t: min(abs(place(t) - c) for c in centres))[:groups], key=place)
    if len(names) != groups or groups < 1:
        return None
    if several and not stacked:
        spread = [place(t) for t in names]
        at = lambda b: min(range(groups), key=lambda i: abs(spread[i] - (b[p] + b[q]) / 2))
    else:
        order = sorted(centres)
        at = lambda b: min(range(len(order)), key=lambda i: abs(order[i] - (b[p] + b[q]) / 2))
    series = []
    for k in colours if several else [None]:
        row = [0 if several else None] * groups
        for (c, b), v in zip(parts, values):
            if k is None or c == k:
                row[at(b)] = v
        if any(v is None for v in row):
            return None
        series.append({"name": known[k][0] if k in known else "", "values": row, "color": "%02X%02X%02X" % (k or colours[0])})
    if several and len(series) > 1 and sum(1 for s in series if not s["name"]) > 0:
        return None  # a colour without a name is not data
    used |= set(names) | set(known.values())
    # An Arabic chart begins at the right.
    if not lying and sum(1 for t in names if re.search(r"[\u0600-\u06ff]", t[0])) * 2 > len(names):
        names = names[::-1]
        for x in series:
            x["values"] = x["values"][::-1]
    return {"type": "bar", "horizontal": lying, "stacked": stacked and several, "title": title_of(words, y0 if lying else min(y0, min([t[2] for t in taken], default=y0)), x0, x1, used), "labels": [t[0] for t in names], "series": series, "exact": exact, "scale": bool(scale)}


def pie(img, words, flat):
    h, w = img.shape[:2]
    parts = []
    for c, m, _ in flat:
        bs = [b for b in boxes(m, 60) if b[4] > h * w * 0.0015]
        if bs:
            b = max(bs, key=lambda x: x[4])
            n, lab, st, mid = cv2.connectedComponentsWithStats(m, connectivity=4)
            i = 1 + int(np.argmax(st[1:, 4]))
            parts.append((c, b, st[i, 4], (float(mid[i][0]), float(mid[i][1])), lab == i))
    if len(parts) < 2:
        return None
    # The disc: what the biggest parts cover together.
    biggest = max(p[2] for p in parts)
    parts = [p for p in parts if p[2] > biggest * 0.01]
    whole = np.zeros((h, w), np.uint8)
    for p in parts:
        whole |= p[4].astype(np.uint8)
    whole = cv2.morphologyEx(whole, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    cs, _ = cv2.findContours(whole, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    disc = max(cs, key=cv2.contourArea)
    (cx, cy), r = cv2.minEnclosingCircle(disc)
    if cv2.contourArea(disc) < math.pi * r * r * 0.9 or r < 25:
        return None
    parts = [p for p in parts if math.hypot(p[3][0] - cx, p[3][1] - cy) < r * 1.02 and p[1][0] > cx - r - 3 and p[1][2] < cx + r + 3]
    # By the angle, on a ring near the edge: words written on the slices take pixels away.
    turn = {i: 0 for i in range(len(parts))}
    angles = {i: [] for i in turn}
    N = 1440
    for rr in (0.9, 0.93, 0.96):
        for k in range(N):
            a = 2 * math.pi * k / N
            x, y = int(round(cx + r * rr * math.cos(a))), int(round(cy + r * rr * math.sin(a)))
            if 0 <= x < w and 0 <= y < h:
                for i, p in enumerate(parts):
                    if p[4][y, x]:
                        turn[i] += 1
                        angles[i].append(a)
                        break
    total = sum(turn.values())
    if total < N * 3 * 0.9:
        return None
    share = [100 * turn[i] / total for i in range(len(parts))]
    if min(share) < 0.3:
        return None
    middle = [math.atan2(np.mean(np.sin(angles[i])), np.mean(np.cos(angles[i]))) for i in range(len(parts))]
    texts = [t for t in words]
    away = lambda t, i: math.hypot((t[1] + t[3]) / 2 - (cx + r * 0.65 * math.cos(middle[i])), (t[2] + t[4]) / 2 - (cy + r * 0.65 * math.sin(middle[i])))
    # "Agriculture 51%" in one phrase.
    figures, names = {}, {}
    split = []
    for t in texts:
        m = re.match(r"^(.*?[^\W\d_].*?)[\s:(–-]*([\d., ]+\s?[%٪])\)?$", t[0])
        if m and number(m.group(2)) is not None:
            split.append((t, m.group(1).strip(" :(-–"), number(m.group(2))))
        elif re.search(r"[%٪]", t[0]) and number(t[0]) is not None or (number(t[0]) is not None and math.hypot((t[1] + t[3]) / 2 - cx, (t[2] + t[4]) / 2 - cy) < r * 1.35):
            split.append((t, "", number(t[0])))
    pct = [s for s in split if re.search(r"[%٪]", s[0][0])]
    use = pct if len(pct) >= len(parts) else split
    for t, name, v in use:
        i = min(range(len(parts)), key=lambda k: away(t, k))
        if i not in figures or away(t, i) < away(figures[i][0], i):
            figures[i] = (t, v)
            if name:
                names[i] = name
    spots = []
    for c, m, _ in flat:
        for b in boxes(m, 12):
            if math.hypot((b[0] + b[2]) / 2 - cx, (b[1] + b[3]) / 2 - cy) > r * 1.05 and b[4] > (b[2] - b[0]) * (b[3] - b[1]) * 0.6:
                spots.append((c, b))
    taken = {f[0] for f in figures.values()}
    known = legend(words, spots, taken)
    top = cy - r
    for i, p in enumerate(parts):
        if i in names:
            continue
        if p[0] in known:
            names[i] = re.sub(r"[\s:(–-]*[\d., ]+\s?[%٪]\)?$", "", known[p[0]][0]) or known[p[0]][0]
            taken.add(known[p[0]])
    if len(names) < len(parts):
        out = [t for t in words if t not in taken and number(t[0]) is None and math.hypot((t[1] + t[3]) / 2 - cx, (t[2] + t[4]) / 2 - cy) < r * 1.9 + (t[3] - t[1]) / 2]
        pairs = sorted((away(t, i), i, t) for t in out for i in range(len(parts)) if i not in names)
        for _, i, t in pairs:
            if i not in names and t not in taken:
                names[i] = t[0]
                taken.add(t)
    if len(names) < len(parts):
        return None
    exact, values = False, [tidy(v, 0.1) for v in share]
    if len(figures) == len(parts):
        f = [figures[i][1] for i in range(len(parts))]
        s = sum(f)
        if s and all(abs(100 * v / s - m) < 1.6 for v, m in zip(f, share)):
            values, exact = f, True
    order = sorted(range(len(parts)), key=lambda i: (middle[i] + math.pi / 2) % (2 * math.pi))
    return {"type": "pie", "title": title_of(words, top, cx - r, cx + r, taken), "labels": [names[i] for i in order], "series": [{"name": "", "values": [values[i] for i in order]}], "exact": exact, "scale": True, "percent": not exact or bool(pct)}


def tints(img):
    """A thin line has no flat colour: its pixels are put together by their tint."""
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV)
    alive = (hsv[..., 1] > 60) & (hsv[..., 2] > 50)
    hist = np.bincount(hsv[..., 0][alive], minlength=180).astype(float)
    hist = np.convolve(np.concatenate([hist[-4:], hist, hist[:4]]), np.ones(9), "valid")
    out = []
    while len(out) < 8:
        t = int(np.argmax(hist))
        if hist[t] < img.shape[1] * 0.4:
            return out
        far = np.abs((hsv[..., 0].astype(int) - t + 90) % 180 - 90)
        m = (alive & (far <= 7)).astype(np.uint8)
        strong = img[(m > 0) & (hsv[..., 1] >= np.percentile(hsv[..., 1][m > 0], 60))]
        out.append((tuple(int(v) for v in np.median(strong, axis=0)), m, int(m.sum())))
        for d in range(-14, 15):
            hist[(t + d) % 180] = 0
    return out


def lines(img, words, flat):
    h, w = img.shape[:2]
    curves, lost = [], []
    flat = tints(img) + [f for f in flat if max(f[0]) - min(f[0]) <= 40]
    for c, m, n in flat:
        ys, xs = np.nonzero(m)
        if len(xs) < 40:
            continue
        got = [b for b in boxes(m, 3)]
        if not got:
            continue
        left, right = min(b[0] for b in got), max(b[2] for b in got)
        cols = np.unique(xs)
        # The frame is not a line of the chart.
        if m.sum(axis=1).max() > 0.6 * (right - left) and m.sum(axis=0).max() > 0.6 * h:
            continue
        # A line goes across the picture and is thin. Another line that crosses it cuts it in pieces.
        keys = [b for b in got if b[2] - b[0] < w * 0.2 and any(b[2] - b[0] < 4.5 * (t[4] - t[2]) and abs((t[2] + t[4]) / 2 - (b[1] + b[3]) / 2) < 0.6 * (t[4] - t[2]) and (0 <= t[1] - b[2] < 2.5 * (t[4] - t[2]) or 0 <= b[0] - t[3] < 2.5 * (t[4] - t[2])) and (number(t[0]) is None or re.match(r"^(19|20)\d\d$", t[0])) for t in words)]
        body = [b for b in got if b not in keys] or got
        big = (min(b[0] for b in body), min(b[1] for b in body), max(b[2] for b in body), max(b[3] for b in body), 0)
        own = m.copy()
        for b in keys:
            own[b[1]:b[3], b[0]:b[2]] = 0
        covered = int((own[:, big[0]:big[2]].sum(axis=0) > 0).sum())
        if big[2] - big[0] < w * 0.25 or len(xs) > len(cols) * h * 0.12:
            continue
        if covered < 0.75 * (big[2] - big[0]):
            lost.append(c)
            continue
        curves.append((c, own, big, keys))
    if any(max(c) - min(c) > 40 for c in lost):
        return None  # a line that cannot be followed: nothing is better than half of the chart
    # A grey line beside a coloured one is the frame or the grid.
    if any(max(c) - min(c) > 40 for c, *_ in curves):
        curves = [x for x in curves if max(x[0]) - min(x[0]) > 24]
    curves = [x for x in curves if not (min(x[0]) > 150 and max(x[0]) - min(x[0]) < 24)]
    if not curves:
        return None
    x0, x1 = min(b[0] for _, _, b, _ in curves), max(b[2] for _, _, b, _ in curves)
    y0, y1 = min(b[1] for _, _, b, _ in curves), max(b[3] for _, _, b, _ in curves)
    scale = axis_y(words, x0 + 12, x1 - 12)
    if not scale:
        return None
    ticks = [p for p, _ in scale[2]]
    near_ = [t for t in words if number(t[0]) is not None and any(abs((t[2] + t[4]) / 2 - p) < 0.6 for p in ticks) and t[3] <= x0 + 16]
    if near_:
        end = max(t[3] for t in near_)
        scale = on_marks(img, scale, end + 1, max(x0 - 1, end + 8))
    marks = {t for t in words if number(t[0]) is not None and any(abs((t[2] + t[4]) / 2 - p) < 0.6 for p in ticks) and (t[3] <= x0 + 16 or t[1] >= x1 - 16)}
    tall = sorted(t[4] - t[2] for t in words)[len(words) // 2]
    under = [t for t in words if t not in marks and (t[2] + t[4]) / 2 > max(max(ticks), y1) + 2 and x0 - 1.5 * (t[3] - t[1]) < (t[1] + t[3]) / 2 < x1 + 1.5 * (t[3] - t[1])]
    if len(under) < 2:
        return None
    first = min(t[2] for t in under)
    names = sorted([t for t in under if t[2] < first + 1.8 * tall], key=lambda t: t[1] + t[3])
    used = marks | set(names)
    spots = [(c, b) for c, _, _, keys in curves for b in keys]
    known = legend(words, spots, used)
    if len(curves) > 1 and any(c not in known for c, *_ in curves):
        return None
    series = []
    for c, own, big, _ in curves:
        row = []
        for t in names:
            x = (t[1] + t[3]) / 2
            x = min(max(x, big[0]), big[2] - 1)
            col = np.nonzero(own[:, max(0, int(x) - 1) : int(x) + 2])[0]
            if not len(col) or abs(x - (t[1] + t[3]) / 2) > 12:
                return None
            row.append(tidy(scale[0] * float((col.min() + col.max() + 1) / 2) + scale[1], abs(scale[0])))
        series.append({"name": known[c][0] if c in known else "", "values": row, "color": "%02X%02X%02X" % c})
    # In the order of the legend.
    place = {f"%02X%02X%02X" % c: (round(t[2] / 8), t[1]) for c, t in known.items()}
    series.sort(key=lambda x: place.get(x["color"], (0, 0)))
    used |= set(known.values())
    return {"type": "line", "title": title_of(words, min(y0, min(ticks)) + 2, x0, x1, used), "labels": [t[0] for t in names], "series": series, "exact": False, "scale": True}


def read(img, words, kind, join):
    """{"chart": ...} or {}: what could be measured."""
    # A word with a halo is drawn twice.
    once = []
    for t in words:
        if not any(t[0] == u[0] and abs(t[1] - u[1]) < 3 and abs(t[2] - u[2]) < 3 for u in once):
            once.append(t)
    said = phrases(once, join)
    out = {}
    try:
        if kind in ("bar_chart", "line_chart", "pie_chart", "other", "scatter_plot"):
            flat = flats(img)
            order = {"line_chart": (lines, bars), "pie_chart": (pie,), "scatter_plot": ()}.get(kind, (bars, pie, lines))
            for f in order:
                c = f(img, said, flat)
                if c:
                    out["chart"] = c
                    # What else is written: the unit of the axis, the source… It must not be lost with the picture.
                    told = " ".join([c["title"], *c["labels"], *[x["name"] for x in c["series"]]])
                    c["rest"] = [t[0] for t in said if number(t[0]) is None and len(t[0]) > 1 and not re.fullmatch(r"[Il1|\s.\-—_=oO]+", t[0]) and re.search(r"[^\W\d_]", t[0]) and t[0] not in told and not re.search(r"\d\s?[%٪]", t[0])][:6]
                    marks = [t[0] for t in said if number(t[0]) is not None]
                    c["percent"] = bool(c.get("percent")) or (len(marks) > 1 and sum(1 for t in marks if re.search(r"[%٪]", t)) * 2 >= len(marks))
                    break
    except (cv2.error, ValueError, IndexError, ZeroDivisionError, FloatingPointError):
        pass
    if said:
        out["words"] = [t[0] for t in sorted(said, key=lambda t: (round(t[2] / 12), t[1]))][:200]
    return out
