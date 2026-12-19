"""Print a pocket field log for lake ice observations.

    python tools/field_log.py [out_dir]

Writes two PDFs of the same 20-page log (default out_dir: site/field-log/, served with the app):
  field-log-half-letter.pdf  5.5 x 8.5 in pages: a print shop's booklet, or Acrobat's
                             "Booklet" print, folds into a pocket book
  field-log-letter-2up.pdf   two pages per letter sheet (landscape): print at home,
                             cut along the dashed line

The fields match the Ice Log's "Measurements (optional)" so a page can be typed in
after the trip. Units are inches and degrees F, like the form. Needs ReportLab:
pip install ".[fieldlog]".
"""
from __future__ import annotations

import sys
from pathlib import Path

from reportlab.lib.colors import Color, HexColor, white
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.units import inch
from reportlab.pdfgen.canvas import Canvas
from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing

UPLOAD_URL = "https://justmoosinaround.github.io/wild-ice/#tab=report"

W, H = 5.5 * inch, 8.5 * inch
M = 0.38 * inch           # outer margin
X0, X1 = M, W - M
CW = X1 - X0              # content width

INK = HexColor("#1b2328")
ACCENT = HexColor("#0b6e7a")
FAINT = HexColor("#9aa7ad")
FILL = HexColor("#e6eef0")
DOT = Color(0.55, 0.62, 0.66)

VISIT_PAGES = 8      # each visit is a form page with its sketch on the back
WATCH_PAGES = 2


# --- drawing helpers ---------------------------------------------------------

def text(c, x, y, s, size=7.5, bold=False, color=INK, right=False, center=False):
    c.setFont("Helvetica-Bold" if bold else "Helvetica", size)
    c.setFillColor(color)
    if right:
        c.drawRightString(x, y, s)
    elif center:
        c.drawCentredString(x, y, s)
    else:
        c.drawString(x, y, s)


def width(s, size=7.5, bold=False):
    from reportlab.pdfbase.pdfmetrics import stringWidth
    return stringWidth(s, "Helvetica-Bold" if bold else "Helvetica", size)


def hline(c, x0, x1, y, color=INK, w=0.5, dash=None):
    c.setStrokeColor(color)
    c.setLineWidth(w)
    c.setDash(*(dash or ()))
    c.line(x0, y, x1, y)
    c.setDash()


def field(c, x, y, w, label, size=7.5):
    """Label then a write-on line to x + w."""
    text(c, x, y, label, size)
    hline(c, x + width(label, size) + 3, x + w, y - 1.5, FAINT)


def box(c, x, y, label, size=7.5, s=7):
    """Tick box (bottom-left at x, y - 1) with a label; returns the x after it."""
    c.setStrokeColor(INK)
    c.setLineWidth(0.6)
    c.rect(x, y - 1, s, s, stroke=1, fill=0)
    text(c, x + s + 3, y, label, size)
    return x + s + 3 + width(label, size) + 9


def boxes(c, x, y, labels, size=7.5):
    for lab in labels:
        x = box(c, x, y, lab, size)
    return x


def digits(c, x, y, n, decimal_at=None, size=11):
    """n write-in boxes, one digit each (bottom at y - 3); a printed dot before
    box decimal_at. Returns the x after the last box."""
    c.setStrokeColor(INK)
    c.setLineWidth(0.6)
    for i in range(n):
        if i == decimal_at:
            c.setFillColor(INK)
            c.circle(x + 2, y - 2, 0.9, stroke=0, fill=1)
            x += 4
        c.rect(x, y - 3, size, size, stroke=1, fill=0)
        x += size + 1
    return x - 1


def qr(c, data, x, y, size):
    """A QR code with its bottom-left at x, y."""
    w = QrCodeWidget(data, barBorder=0)
    x0, y0, x1, y1 = w.getBounds()
    d = Drawing(size, size, transform=[size / (x1 - x0), 0, 0, size / (y1 - y0), 0, 0])
    d.add(w)
    renderPDF.draw(d, c, x, y)


def corner_marks(c, arm=0.15 * inch, inset=0.1 * inch, top=H - 0.5 * inch - 4):
    """Filled L-shapes at the four corners, so a photo's edges are easy to find.
    The top pair sits just under the header band."""
    c.setFillColor(INK)
    t = 2.2
    for x, sx in ((inset, 1), (W - inset, -1)):
        for y, sy in ((inset, 1), (top, -1)):
            c.rect(min(x, x + sx * arm), min(y, y + sy * t), arm, t, stroke=0, fill=1)
            c.rect(min(x, x + sx * t), min(y, y + sy * arm), t, arm, stroke=0, fill=1)


def section(c, y, title, note=None):
    """Small accent heading with a rule; returns y below it."""
    text(c, X0, y, title.upper(), 7, bold=True, color=ACCENT)
    if note:
        text(c, X0 + width(title.upper(), 7, True) + 6, y, note, 6.5, color=FAINT)
    hline(c, X0, X1, y - 3, ACCENT, 0.6)
    return y - 14


def table(c, x, y, cols, heads, rows, row_h=15, head_h=13, first_col=None, size=6.8):
    """Grid with a shaded header row; returns the y of its bottom edge."""
    total = sum(cols)
    c.setFillColor(FILL)
    c.rect(x, y - head_h, total, head_h, stroke=0, fill=1)
    cx = x
    for wcol, h in zip(cols, heads):
        text(c, cx + wcol / 2, y - head_h + 4, h, size, bold=True, center=True)
        cx += wcol
    bottom = y - head_h - rows * row_h
    c.setStrokeColor(INK)
    c.setLineWidth(0.5)
    c.rect(x, bottom, total, head_h + rows * row_h, stroke=1, fill=0)
    c.setLineWidth(0.35)
    for i in range(rows + 1):
        yy = y - head_h - i * row_h
        c.line(x, yy, x + total, yy)
    cx = x
    for wcol in cols[:-1]:
        cx += wcol
        c.line(cx, y, cx, bottom)
    if first_col:
        for i, lab in enumerate(first_col):
            text(c, x + 4, y - head_h - (i + 1) * row_h + 4.5, lab, size)
    return bottom


def ruled(c, y, n, gap=14):
    for i in range(n):
        hline(c, X0, X1, y - i * gap, FAINT, 0.4)
    return y - (n - 1) * gap


def dot_grid(c, x, y, w, h, step=0.25 * inch):
    c.setStrokeColor(INK)
    c.setLineWidth(0.5)
    c.rect(x, y, w, h, stroke=1, fill=0)
    c.setFillColor(DOT)
    gx = x + step
    while gx < x + w - 1:
        gy = y + step
        while gy < y + h - 1:
            c.circle(gx, gy, 0.45, stroke=0, fill=1)
            gy += step
        gx += step


def header(c, title, right=None):
    c.setFillColor(ACCENT)
    c.rect(0, H - 0.5 * inch, W, 0.5 * inch, stroke=0, fill=1)
    text(c, X0, H - 0.31 * inch, title, 11, bold=True, color=white)
    if right:
        text(c, X1, H - 0.31 * inch, right, 7, color=white, right=True)
    return H - 0.5 * inch - 18


def footer(c, page):
    text(c, X0, 0.24 * inch, "Wild Ice field log", 6, color=FAINT)
    text(c, X1, 0.24 * inch, f"{page}", 6.5, color=FAINT, right=True)


# --- pages -------------------------------------------------------------------

def cover(c, page):
    c.setFillColor(ACCENT)
    c.rect(0, H * 0.52, W, H * 0.48, stroke=0, fill=1)
    # a lake outline with ice: a few concentric rings
    c.setStrokeColor(white)
    for i, r in enumerate((1.25, 0.95, 0.65)):
        c.setLineWidth(1.4 - i * 0.35)
        c.ellipse(W / 2 - r * inch * 1.2, H * 0.73 - r * inch * 0.62,
                  W / 2 + r * inch * 1.2, H * 0.73 + r * inch * 0.62, stroke=1, fill=0)
    text(c, W / 2, H * 0.585, "WILD ICE", 22, bold=True, color=white, center=True)
    text(c, W / 2, H * 0.555, "FIELD LOG", 11, color=white, center=True)
    y = H * 0.44
    for label in ("Name", "Season", "Phone (if found)", "Email (if found)"):
        field(c, X0, y, CW, label, 9)
        y -= 26
    y -= 22
    y = section(c, y, "In this book")
    after = 5 + 2 * VISIT_PAGES
    rows = [("Reference: stages, ice, surface, wind", "2"),
            ("How to measure", "3"),
            ("Paired lakes", "4"),
            (f"Lake visits ({VISIT_PAGES}), sketch on the back", f"5–{after - 1}"),
            (f"Freeze-up watch ({WATCH_PAGES})", f"{after}–{after + WATCH_PAGES - 1}"),
            ("Season index", f"{after + WATCH_PAGES}"),
            ("Notes", f"{after + WATCH_PAGES + 1}")]
    for name, pg in rows:
        text(c, X0, y, name, 8)
        text(c, X1, y, pg, 8, right=True)
        y -= 12


def stage_icon(c, cx, cy, kind):
    """Lake (ellipse) with the ice part shaded."""
    rx, ry = 15, 9
    c.setLineWidth(0.6)
    c.setStrokeColor(INK)
    p = c.beginPath()
    p.ellipse(cx - rx, cy - ry, 2 * rx, 2 * ry)
    c.setFillColor(white)
    c.drawPath(p, stroke=0, fill=1)
    c.saveState()
    c.clipPath(p, stroke=0, fill=0)
    c.setFillColor(FAINT)
    if kind == "edges":
        c.setLineWidth(3.5)
        c.setStrokeColor(FAINT)
        c.ellipse(cx - rx, cy - ry, cx + rx, cy + ry, stroke=1, fill=0)
    elif kind == "partial":
        c.rect(cx - rx, cy - ry, rx * 1.15, 2 * ry, stroke=0, fill=1)
    elif kind == "full":
        c.rect(cx - rx, cy - ry, 2 * rx, 2 * ry, stroke=0, fill=1)
    c.restoreState()
    c.setStrokeColor(INK)
    c.ellipse(cx - rx, cy - ry, cx + rx, cy + ry, stroke=1, fill=0)


# Surface types: (key, short word, what it means). The visit page ticks the word;
# the icon makes each one quick to find.
SURFACES = [
    ("glassy", "Glassy", "smooth, dark, reflects"),
    ("bumpy", "Bumpy", "frozen chop or waves"),
    ("ridges", "Ridges", "pressure ridges, heaves"),
    ("cracks", "Cracks", "a crack network"),
    ("frost", "Hoarfrost", "frost feathers on top"),
    ("slush", "Slush", "slush or water on top"),
    ("refrozen", "Refrozen", "refrozen slush, rough"),
    ("chewed", "Chewed", "skate-chewed, scratched"),
    ("snow", "Snow", "snow-covered"),
]


def surface_icon(c, kind, x, y, s=10):
    """A small line drawing in the s x s square with bottom-left (x, y)."""
    c.saveState()
    c.setStrokeColor(ACCENT)
    c.setFillColor(ACCENT)
    c.setLineWidth(0.8)
    c.setLineCap(1)
    c.setLineJoin(1)
    base = y + s * 0.3
    if kind == "glassy":          # flat ice with a glint
        c.line(x, base, x + s, base)
        c.line(x + s * 0.35, base + s * 0.25, x + s * 0.55, base + s * 0.65)
        c.line(x + s * 0.55, base + s * 0.25, x + s * 0.75, base + s * 0.65)
    elif kind == "bumpy":         # waves
        p = c.beginPath()
        p.moveTo(x, base + s * 0.2)
        for i in range(2):
            x0 = x + i * s / 2
            p.curveTo(x0 + s * 0.12, base + s * 0.55, x0 + s * 0.25, base + s * 0.55, x0 + s * 0.25, base + s * 0.2)
            p.curveTo(x0 + s * 0.25, base - s * 0.15, x0 + s * 0.38, base - s * 0.15, x0 + s * 0.5, base + s * 0.2)
        c.drawPath(p, stroke=1, fill=0)
    elif kind == "ridges":        # a heaved ridge
        p = c.beginPath()
        p.moveTo(x, base)
        p.lineTo(x + s * 0.3, base)
        p.lineTo(x + s * 0.5, base + s * 0.6)
        p.lineTo(x + s * 0.7, base)
        p.lineTo(x + s, base)
        c.drawPath(p, stroke=1, fill=0)
    elif kind == "cracks":        # branching lines
        c.line(x + s * 0.05, y + s * 0.85, x + s * 0.45, y + s * 0.5)
        c.line(x + s * 0.45, y + s * 0.5, x + s * 0.95, y + s * 0.6)
        c.line(x + s * 0.45, y + s * 0.5, x + s * 0.35, y + s * 0.05)
        c.line(x + s * 0.7, y + s * 0.55, x + s * 0.85, y + s * 0.15)
    elif kind == "frost":         # frost feather
        cx, cy = x + s / 2, y + s / 2
        c.line(cx, y + s * 0.05, cx, y + s * 0.95)
        for t in (0.3, 0.55, 0.8):
            yy = y + s * t
            c.line(cx, yy - s * 0.12, cx - s * 0.3, yy + s * 0.05)
            c.line(cx, yy - s * 0.12, cx + s * 0.3, yy + s * 0.05)
    elif kind == "slush":         # ice line with water drops on it
        c.line(x, base, x + s, base)
        for dx in (0.2, 0.5, 0.8):
            c.circle(x + s * dx, base + s * 0.25, s * 0.09, stroke=0, fill=1)
    elif kind == "refrozen":      # lumpy, uneven surface
        p = c.beginPath()
        p.moveTo(x, base)
        pts = [(0.12, 0.35), (0.25, 0.1), (0.38, 0.5), (0.52, 0.15), (0.65, 0.45), (0.8, 0.05), (0.9, 0.3), (1.0, 0.0)]
        for px, py in pts:
            p.lineTo(x + s * px, base + s * py)
        c.drawPath(p, stroke=1, fill=0)
    elif kind == "chewed":        # crossing skate marks
        c.line(x, base - s * 0.1, x + s, base)
        p = c.beginPath()
        p.moveTo(x + s * 0.05, base + s * 0.5)
        p.curveTo(x + s * 0.35, base + s * 0.1, x + s * 0.65, base + s * 0.1, x + s * 0.95, base + s * 0.5)
        c.drawPath(p, stroke=1, fill=0)
        c.line(x + s * 0.15, base + s * 0.05, x + s * 0.55, base + s * 0.6)
    elif kind == "snow":          # a mound of snow on the ice
        c.line(x, base, x + s, base)
        p = c.beginPath()
        p.moveTo(x + s * 0.1, base)
        p.curveTo(x + s * 0.25, base + s * 0.55, x + s * 0.75, base + s * 0.55, x + s * 0.9, base)
        c.drawPath(p, stroke=1, fill=1)
    c.restoreState()


def reference(c, page):
    y = header(c, "Reference")
    y = section(c, y, "Freeze-up stage")
    stages = [("open", "O  Open water"), ("edges", "E  Ice at the edges"),
              ("partial", "P  Partly covered"), ("full", "F  Fully covered")]
    colw = CW / 4
    for i, (kind, lab) in enumerate(stages):
        cx = X0 + colw * i + colw / 2
        stage_icon(c, cx, y - 6, kind)
        text(c, cx, y - 25, lab, 6.5, center=True)
    y -= 42
    y = section(c, y, "Ice types")
    for name, desc in (("Clear (black)", "grows down from the water; dark, see-through, strongest"),
                       ("White", "snow ice or refrozen slush on top; cloudy, weaker"),
                       ("Gray / candled", "thawing ice turning to vertical crystals; rotten")):
        text(c, X0, y, name, 7.5, bold=True)
        text(c, X0 + 70, y, desc, 7)
        y -= 11
    y -= 6
    y = section(c, y, "Surface", "tick all that apply on a visit page")
    for i, (kind, word, desc) in enumerate(SURFACES):
        col, row = i % 2, i // 2
        x = X0 + col * (CW / 2)
        yy = y - row * 13
        surface_icon(c, kind, x, yy - 2)
        text(c, x + 15, yy, word, 7.5, bold=True)
        text(c, x + 15 + width(word, 7.5, True) + 4, yy, desc, 6.8)
    y -= 5 * 13 + 4
    y = section(c, y, "Grade", "the Ice Log scale; A to C is worth the drive")
    for g, d in (("A+ A A-", "clear, deep, smooth"),
                 ("B+ B B-", "some texture, minor cracks"),
                 ("C+ C C-", "texture, cracks, variable"),
                 ("D+ D D-", "difficult, even with poles"),
                 ("F", "unskateable")):
        text(c, X0, y, g, 8, bold=True)
        text(c, X0 + 44, y, d, 7)
        y -= 10.5
    y -= 0.5
    text(c, X0, y, "On a visit page, tick a letter, then +, none or − (F is just F).", 6.8, color=FAINT)
    y -= 13
    y = section(c, y, "Wind class", "at the lake, now")
    for k, d in (("0", "Calm: smoke rises straight, water mirror-flat"),
                 ("1", "Light: leaves rustle, small ripples (under 10 mph)"),
                 ("2", "Breezy: small branches move, small waves (10–20 mph)"),
                 ("3", "Strong: big branches sway, whitecaps (over 20 mph)")):
        text(c, X0, y, k, 7.5, bold=True, color=ACCENT)
        text(c, X0 + 12, y, d, 7)
        y -= 11
    y -= 6
    y = section(c, y, "Weather conditions")
    text(c, X0, y, "Clear · Partly cloudy · Overcast · Fog · Snowing · Raining", 7)
    y -= 20
    y = section(c, y, "Why it matters")
    rows = [("Open-water and snow visits", "when the model calls ice too early, or bare too soon"),
            ("Freeze-up stage, water temp", "how fast each lake cools before it freezes"),
            ("Wind on the freeze-up night", "whether new ice will be glassy or bumpy"),
            ("Clear and white ice", "how fast ice grows, and how much snow ice forms"),
            ("Snow on ice vs. on shore", "how fast wind clears snow, when it turns to slush"),
            ("After a thaw", "what a thaw leaves: glass, rough refreeze or snow"),
            ("Air temp at the lake", "where the weather data runs warm or cold")]
    cols = [CW * 0.38, CW * 0.62]
    row_h = 12.5
    table(c, X0, y + 4, cols, ["What you record", "What it teaches the forecast"], len(rows),
          row_h=row_h, first_col=[k for k, _ in rows])
    for i, (_, d) in enumerate(rows):
        text(c, X0 + cols[0] + 4, y + 4 - 13 - (i + 1) * row_h + 4, d, 6.8)
    footer(c, page)


def how_to(c, page):
    y = header(c, "How to measure")
    items = [
        ("Ice thickness", [
            "Use a hole, crack or the edge of open water, or drill. Hook a tape",
            "under the ice. Write total ice first, then clear and white if you",
            "can tell them apart; up to 3 sites. Estimate is your own guess.",
            "Write inches to a tenth, e.g. 4.5.",
        ]),
        ("Snow on the ice", [
            "Push a ruler to the ice at 5 places a few steps apart; write the",
            "average. Note slush: water seeping up into the hole or the snow.",
        ]),
        ("Snow on shore", [
            "One depth on shore, out of drifts. Compared with the ice, it may show",
            "how much the wind has cleared (a hunch we're testing).",
        ]),
        ("Water temperature", [
            "Probe thermometer about 4 in down, same place each visit, from a",
            "dock or rock.",
        ]),
        ("Air temperature", [
            "A thermometer in the shade, or the car's reading at the lake.",
            "We compare it with the weather data for that lake and hour, to",
            "see if the data runs warm or cold there.",
        ]),
        ("Freeze-up night", [
            "If you see the night it caught: calm or windy? Our hunch: glassy",
            "ice means a calm freeze, bumpy frozen chop a windy one.",
        ]),
        ("Photos", [
            "One photo from the same place on shore each visit is gold, and more",
            "so on a clear day when the satellite passes.",
        ]),
    ]
    for title, body in items:
        text(c, X0, y, title, 8, bold=True)
        y -= 10.5
        for line in body:
            text(c, X0, y, line, 7.2)
            y -= 9.5
        y -= 6
    y -= 2
    y = section(c, y, "Out on new ice")
    y = bullets(c, y, [
        "Never go alone.",
        "Wear ice picks, and test ahead with a spud bar or pole.",
        "Thickness changes across a lake. Expect thinner ice near inlets,",
        "  outlets, springs, docks and reeds.",
        "These measurements help the forecast. They don't mean the ice is safe.",
    ])
    y -= 12
    y = section(c, y, "Typing a visit into the Ice Log", "after the trip")
    y = bullets(c, y, [
        "Open the lake in the app. Under How's the ice, tap the condition.",
        "Tap Add details. Pick a grade.",
        "Open Measurements (optional). Set the freeze-up stage, then type",
        "  the average of your sites: clear ice, white ice, snow on the ice.",
        "  Add the water temperature if you took it.",
        "Put everything else in the trip report box: total ice, your estimate,",
        "  surface, wind, what made it rough, anything unusual.",
        "Tick Entered in the Ice Log at the bottom of the visit page.",
    ], numbered=True)
    y -= 4
    text(c, X0, y, "Or skip the typing: on the Report tab, photograph the page and", 7.2)
    text(c, X0, y - 9.8, "check what it read before you post. Scan to open it:", 7.2)
    qr(c, UPLOAD_URL, X0, y - 9.8 - 8 - 0.85 * inch, 0.85 * inch)
    footer(c, page)


def bullets(c, y, lines, numbered=False, size=7.2, gap=9.8):
    """A list; lines starting with two spaces continue the item above."""
    n = 0
    for line in lines:
        if line.startswith("  "):
            text(c, X0 + 11, y, line.strip(), size)
        else:
            n += 1
            mark = f"{n}." if numbered else "•"
            text(c, X0, y, mark, size, bold=numbered, color=ACCENT)
            text(c, X0 + 11, y, line, size)
        y -= gap
    return y


def visit(c, page):
    y = header(c, "Lake visit", "LAKE VISIT · v2")
    corner_marks(c)
    field(c, X0, y, CW * 0.5, "Date (m/d/y)", 8.5)
    field(c, X0 + CW * 0.55, y, CW * 0.45, "Time", 8.5)
    y -= 20
    field(c, X0, y, CW, "Lake (print clearly)", 8.5)
    y -= 16
    field(c, X0, y, CW, "With")
    y -= 16
    field(c, X0, y, CW, "Location / GPS / elevation")
    y -= 18
    y = section(c, y, "Weather")
    field(c, X0, y, CW * 0.22, "Air °F/°C")
    x = X0 + CW * 0.26
    text(c, x, y, "Wind", 7.5)
    boxes(c, x + 22, y, ["0", "1", "2", "3"])
    field(c, X0 + CW * 0.66, y, CW * 0.34, "Wx")
    y -= 16
    field(c, X0, y, CW, "Since last visit, visually apparent (thaw, rain, snow, wind)")
    y -= 18
    y = section(c, y, "Ice")
    text(c, X0, y, "Condition", 7.5)
    boxes(c, X0 + 42, y, ["Skated", "Rough", "Snow on ice", "Open water"])
    y -= 14
    text(c, X0, y, "Freeze-up", 7.5)
    boxes(c, X0 + 42, y, ["Open", "Edges", "Partly", "Fully covered"])
    y -= 14
    text(c, X0, y, "Grade", 7.5)
    x = boxes(c, X0 + 42, y, ["A", "B", "C", "D", "F"])
    text(c, x + 2, y, "then", 6.5, color=FAINT)
    boxes(c, x + 22, y, ["+", "none", "−"])
    y -= 14
    text(c, X0, y, "Surface", 7.5)
    colw = (CW - 42) / 3
    for i, (kind, word, _) in enumerate(SURFACES):
        x = X0 + 42 + (i % 3) * colw
        yy = y - (i // 3) * 13
        c.setStrokeColor(INK)
        c.setLineWidth(0.6)
        c.rect(x, yy - 1, 7, 7, stroke=1, fill=0)
        surface_icon(c, kind, x + 11, yy - 2)
        text(c, x + 25, yy, word, 7.5)
    y -= 2 * 13 + 10
    cols = [CW * 0.31] + [CW * 0.1725] * 4
    row_h, head_h = 16, 13
    top = y
    y = table(c, X0, y, cols, ["Depth (in)", "Site 1", "Site 2", "Site 3", "Estimate"], 5,
              row_h=row_h, head_h=head_h,
              first_col=["Total ice", "Clear ice", "White ice", "Snow on ice", "Slush"])
    base = top - head_h - 5 * row_h + 5
    for k in range(3):
        boxes(c, X0 + cols[0] + k * cols[1] + 5, base, ["Yes", "No"], 6.5)
    c.setFillColor(FILL)
    c.rect(X0 + cols[0] + 3 * cols[1] + 0.5, y + 0.5, cols[1] - 1, row_h - 1, stroke=0, fill=1)
    y -= 16
    field(c, X0, y, CW * 0.45, "Water near shore °F/°C")
    field(c, X0 + CW * 0.55, y, CW * 0.45, "Snow on shore (in)")
    y -= 17
    field(c, X0, y, CW, "What made it rough?")
    y -= 18
    y = section(c, y, "Notes", "sketch on the back")
    bottom = 0.62 * inch
    n = int((y - 2 - bottom) // 14) + 1
    y = ruled(c, y - 2, n, 14)
    y -= 16
    box(c, X0, y, "Entered in the Ice Log")
    field(c, X0 + CW * 0.55, y, CW * 0.45, "Photos #")
    footer(c, page)


def sketch(c, page):
    y = header(c, "Sketch", f"back of page {page - 1}")
    text(c, X0, y, "Shoreline, sites 1–3, cracks, open water, where you skated. Mark north.",
         6.8, color=FAINT)
    dot_grid(c, X0, 0.5 * inch, CW, y - 0.5 * inch - 8)
    footer(c, page)


def watch(c, page):
    y = header(c, "Freeze-up watch", "one lake, all fall")
    field(c, X0, y, CW * 0.62, "Lake")
    field(c, X0 + CW * 0.65, y, CW * 0.35, "Location")
    y -= 13
    text(c, X0, y, "Stage: O open · E edges · P partly · F fully covered    Night: C calm · W windy", 6.5, color=FAINT)
    y -= 8
    cols = [0.13, 0.12, 0.14, 0.11, 0.11, 0.39]
    cols = [CW * f for f in cols]
    rows = 22
    row_h = (y - 0.75 * inch - 13) / rows
    y = table(c, X0, y, cols, ["Date", "Air °F", "Water °F", "Stage", "Night", "Ice looks / notes"],
              rows, row_h=row_h)
    y -= 12
    field(c, X0, y, CW * 0.62, "First ice at the edges")
    field(c, X0 + CW * 0.65, y, CW * 0.35, "Fully covered")
    footer(c, page)


def paired(c, page):
    y = header(c, "Paired lakes", "same day, two nearby lakes")
    field(c, X0, y, CW * 0.48, "Lake A")
    field(c, X0 + CW * 0.52, y, CW * 0.48, "Lake B")
    y -= 13
    text(c, X0, y, "Different size or depth, same weather: the difference is the lake.", 6.5, color=FAINT)
    y -= 8
    cols = [CW * f for f in (0.14, 0.13, 0.13, 0.1, 0.1, 0.4)]
    rows = 22
    row_h = (y - 0.55 * inch - 13) / rows
    table(c, X0, y, cols, ["Date", "Water A", "Water B", "Stage A", "Stage B", "Notes"], rows, row_h=row_h)
    footer(c, page)


def index(c, page):
    y = header(c, "Season index")
    cols = [CW * f for f in (0.1, 0.16, 0.38, 0.24, 0.12)]
    rows = 26
    row_h = (y - 0.55 * inch - 13) / rows
    table(c, X0, y, cols, ["Page", "Date", "Lake", "Condition", "Entered"], rows, row_h=row_h)
    footer(c, page)


def notes(c, page):
    y = header(c, "Notes")
    dot_grid(c, X0, 0.5 * inch, CW, y - 0.5 * inch + 6)
    footer(c, page)


def pages():
    # A visit form sits on a right-hand (odd) page so its sketch is on the back.
    out = [cover, reference, how_to, paired]
    out += [visit, sketch] * VISIT_PAGES
    out += [watch] * WATCH_PAGES
    out += [index, notes]
    return out


# --- output ------------------------------------------------------------------

def half_letter(path: Path) -> None:
    c = Canvas(str(path), pagesize=(W, H))
    c.setTitle("Wild Ice field log")
    for n, draw in enumerate(pages(), 1):
        draw(c, n)
        c.showPage()
    c.save()


def letter_2up(path: Path) -> None:
    """Two half-letter pages side by side on landscape letter, dashed cut line between."""
    pw, ph = landscape(letter)
    c = Canvas(str(path), pagesize=(pw, ph))
    c.setTitle("Wild Ice field log (2 per sheet)")
    ps = pages()
    for i in range(0, len(ps), 2):
        for j, draw in enumerate(ps[i:i + 2]):
            c.saveState()
            c.translate(j * W, 0)
            p = c.beginPath()
            p.rect(0, 0, W, H)
            c.clipPath(p, stroke=0, fill=0)
            draw(c, i + j + 1)
            c.restoreState()
        c.setStrokeColor(FAINT)
        c.setLineWidth(0.5)
        c.setDash(4, 3)
        c.line(W, 0, W, ph)
        c.setDash()
        c.showPage()
    c.save()


def main(argv: list[str]) -> int:
    out = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parent.parent / "site" / "field-log"
    out.mkdir(parents=True, exist_ok=True)
    half_letter(out / "field-log-half-letter.pdf")
    letter_2up(out / "field-log-letter-2up.pdf")
    print(f"wrote {out}/field-log-half-letter.pdf and field-log-letter-2up.pdf ({len(pages())} pages)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
