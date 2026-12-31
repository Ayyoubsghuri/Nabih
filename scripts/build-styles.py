"""Writes data/design/styles.json: the looks of presentations, from the 26 styles of ppt-agent-skill.

    python -I scripts/build-styles.py <ppt-agent-skill>

ppt-agent-skill (MIT, © 2025 sunbigfly), https://github.com/Akxan/ppt-agent-skill, references/styles/*.md
Taken: the colours, the corners, the backgrounds and what each style is for. The words are written again in English, and
the fonts are replaced by those of Windows. "ember" is Nabih's own.
"""
import json
import re
import sys
from pathlib import Path

SRC = Path(sys.argv[1]) / "references" / "styles"
OUT = Path(__file__).resolve().parent.parent / "data" / "design"
SERIF, SANS = "Georgia", "Segoe UI"
# id: name, for, font of the titles, drawing of the background
ABOUT = {
    "dark_tech": ("Dark tech", "AI, software, data, developers", "Segoe UI Semibold", "dots"),
    "xiaomi_orange": ("Orange launch", "devices, cars, a product launch", "Segoe UI Semibold", "glow"),
    "luxury_purple": ("Black and gold", "luxury, fashion, high-end brands", SERIF, "frame"),
    "nocturne_violet": ("Violet night", "design tools, software products", "Segoe UI Semibold", "dots"),
    "cyberpunk_neon": ("Neon", "video games, esports, web3", "Bahnschrift", "lines"),
    "chrome_y2k": ("Chrome 2000", "retro-futuristic, web3", "Bahnschrift", "stars"),
    "noir_film": ("Black and white film", "photography, documentary, art", "Segoe UI Semibold", "plain"),
    "blue_white": ("Blue and white", "business, training, finance, any general subject", "Segoe UI Semibold", "soft"),
    "fresh_green": ("Fresh green", "health, food, care, nature", SERIF, "soft"),
    "minimal_gray": ("Magazine", "research, law, advice, long reading", SERIF, "rule"),
    "mocha_editorial": ("Mocha", "research, publishing, ideas", SERIF, "rule"),
    "medical_pulse": ("Medical", "medicine, health, insurance", "Segoe UI Semibold", "pulse"),
    "earth_concrete": ("Concrete", "architecture, industry, building", "Segoe UI Semibold", "blocks"),
    "champagne_gold": ("Champagne", "weddings, ceremonies, awards", SERIF, "frame"),
    "liquid_glass": ("Glass", "phones, virtual reality, design", "Segoe UI Semibold", "orbs"),
    "vibrant_rainbow": ("Rainbow", "marketing, creators, events", "Segoe UI Semibold", "orbs"),
    "kindergarten_pop": ("Children", "children, school, parents", "Trebuchet MS", "bubbles"),
    "bauhaus_block": ("Bauhaus", "creative brands, design, teaching", "Segoe UI Semibold", "shapes"),
    "candy_pastel": ("Candy", "cakes, sweets, gentle subjects", SERIF, "bubbles"),
    "royal_red": ("Royal red", "culture, heritage, ceremonies", SERIF, "frame"),
    "sakura_wabi": ("Sakura", "Japan, tea, hotels, calm", SERIF, "sun"),
    "ink_jade": ("Ink", "tea, tradition, calligraphy", SERIF, "sun"),
    "botanic_forest": ("Forest", "outdoors, environment, forestry", SERIF, "hills"),
    "safari_savanna": ("Savanna", "travel, adventure, documentary", SERIF, "hills"),
    "retro_70s": ("Seventies", "cafés, records, vintage", "Trebuchet MS", "stripes"),
    "gov_authority": ("Official", "public administration, solemn meetings", SERIF, "band"),
}


def rgb(c, ground=(255, 255, 255)):
    c = c.strip()
    if c == "transparent":
        return ground
    m = re.match(r"rgba?\(([^)]+)\)", c)
    if m:
        v = [float(x) for x in m[1].split(",")]
        a = v[3] if len(v) > 3 else 1
        return tuple(v[i] * a + ground[i] * (1 - a) for i in range(3))
    h = c.lstrip("#")
    h = "".join(x * 2 for x in h) if len(h) == 3 else h
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def hexa(c):
    return "".join(f"{round(max(0, min(255, x))):02X}" for x in c)


def light(c):
    return (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255


def mix(a, b, k):
    return tuple(x * (1 - k) + y * k for x, y in zip(a, b))


def far(c, ground):
    def lum(v):
        v = [x / 255 for x in v]
        v = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
    a, b = sorted((lum(c), lum(ground)))
    return (b + 0.05) / (a + 0.05)


styles = {}
for f in ("dark", "light", "vibrant", "cultural", "natural"):
    for b in re.findall(r"```json\n(.*?)\n```", (SRC / f"{f}.md").read_text(encoding="utf-8"), re.S):
        j = json.loads(b)
        if j.get("style_id") not in ABOUT:
            continue
        name, use, font, art = ABOUT[j["style_id"]]
        bg = j["background"]
        stops = re.findall(r"#[0-9a-fA-F]{3,6}", bg["primary"])
        many = [hexa(rgb(s)) for s in stops] if len(stops) > 1 else None
        page = rgb(stops[0])
        to = rgb(bg.get("gradient_to") or stops[-1])
        if many:
            # White words on a light gradient cannot be read: the pages take its colours, darker.
            page, to = mix(rgb(stops[0]), (20, 14, 60), 0.62), mix(rgb(stops[-1]), (20, 14, 60), 0.62)
            many = [hexa(mix(rgb(s), (20, 14, 60), 0.3)) for s in stops]
        dark = light(page) < 0.5
        ink = rgb(j["text"]["primary"])
        soft = rgb(j["text"]["secondary"], page)
        card = rgb(j["card"]["gradient_from"], page)
        if far(card, page) < 1.09:
            card = mix(page, (255, 255, 255), 0.09 if dark else 0.6) if light(page) < 0.98 else mix(page, rgb(j["accent"]["primary"][0]), 0.06)
        edge = rgb(j["card"]["border"], card) if j["card"].get("border") else mix(page, ink, 0.2)
        accents = [rgb(c) for c in j["accent"]["primary"] + j["accent"]["secondary"]]
        # The first colour that is seen on the page is the main one.
        main = next((c for c in accents if far(c, page) >= 1.5), accents[0])
        ramp = [main] + [c for c in accents if c != main and far(c, card) >= 1.6 and min(sum(abs(x - y) for x, y in zip(c, o)) for o in [main]) > 60]
        ramp += [mix(main, ink, k) for k in (0.45, 0.72)][: max(0, 3 - len(ramp))]
        styles[j["style_id"]] = {
            "name": name, "for": use, "page": hexa(page), "to": hexa(to), "ink": hexa(ink), "soft": hexa(soft if far(soft, page) >= 3 else mix(ink, page, 0.35)),
            "line": hexa(mix(page, ink, 0.2)), "card": hexa(card), "edge": hexa(edge), "accent": hexa(main), "ramp": [hexa(c) for c in ramp][:5],
            "round": min(24, int(j["card"].get("border_radius") or 0)), "font": font, "art": art, "dark": dark,
            **({"stops": many} if many else {}), **({"glow": [{"x": int(g["x"].rstrip("%")), "y": int(g["y"].rstrip("%")), "color": hexa(rgb(g["color"])), "opacity": g["opacity"]} for g in bg["glow"]]} if bg.get("glow") else {}),
        }
assert len(styles) == 26, len(styles)
styles["ember"] = {
    "name": "Ember", "for": "a bold modern talk, technology, a product, a start-up", "page": "0B0504", "to": "2A0B04", "ink": "FFFFFF", "soft": "C9ADA1", "line": "4A2418", "card": "1E0F0A", "edge": "4F2413",
    "accent": "FF7A1A", "ramp": ["FF7A1A", "FFC78A", "D9260B", "FFE9CF", "8C4A2A"], "round": 16, "font": "Segoe UI Semibold", "art": "ember", "dark": True,
}
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "styles.json").write_text(json.dumps({
    "from": "The styles except ember: ppt-agent-skill, © 2025 sunbigfly, MIT License (LICENSE-ppt-agent-skill.txt), https://github.com/Akxan/ppt-agent-skill. Written by scripts/build-styles.py.",
    "styles": styles}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
(OUT / "LICENSE-ppt-agent-skill.txt").write_text((Path(sys.argv[1]) / "LICENSE").read_text(encoding="utf-8"), encoding="utf-8", newline="\n")
for k, s in styles.items():
    print(k, s["page"], s["ink"], s["card"], s["accent"], s["ramp"], round(far(rgb(s["soft"]), rgb(s["page"])), 1))
