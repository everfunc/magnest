"""Animated README demo from real asciinema recordings.

    python3 assets/terminal.py --record   # run STEPS against your hub with asciinema, write assets/casts/*.cast
    python3 assets/terminal.py            # render assets/terminal.svg from the casts

Commands are typed out; their output is exactly what the recording captured (ANSI stripped, lightly
highlighted). Recording needs `asciinema` (3.x) and a hub with some clones.
"""
import json
import os
import re
import subprocess
import sys
from xml.sax.saxutils import escape as esc

HERE = os.path.dirname(os.path.abspath(__file__))
CASTS = os.path.join(HERE, "casts")
# What the demo runs. Keep outputs free of private paths and company data.
STEPS = [
    "magnest --help | head -11",
    "magnest clone effect-ts/effect",
    "magnest tag alchemy-run/alchemy --dry-run",
    "magnest validate",
]
COLS, ROWS = 100, 30

W, CW, LH, X0, Y0 = 900, 8.45, 20, 22, 66  # width, char width, line height, margins
BH = 17  # banner row height: two 8.5px pixels per cell, close to square with CW
FONT = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace"
PROMPT = [("~/refs", "#7dcfff"), (" ❯ ", "#bb9af7")]
FG, DIM = "#c0caf5", "#565f89"
STEP_OUT = 1.4  # seconds an output burst may take on screen
PAUSE = 1.3  # between a step's last line and the next prompt


def record():
    os.makedirs(CASTS, exist_ok=True)
    for i, cmd in enumerate(STEPS):
        out = os.path.join(CASTS, f"{i:02}.cast")
        env = {**os.environ, "FORCE_COLOR": "1", "COLORTERM": "truecolor", "COLUMNS": str(COLS)}  # colour through the pipe
        subprocess.run(["asciinema", "rec", "--headless", "--overwrite", "--window-size", f"{COLS}x{ROWS}",
                        "--idle-time-limit", "1", "-c", cmd, out], check=True, env=env)
        print(f"recorded {out}")


ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[()][0-9A-Za-z]")


def read_cast(path):
    """[(seconds_from_start, line)] for every completed output line of one recording."""
    with open(path) as f:
        header = json.loads(f.readline())
        events = [json.loads(l) for l in f if l.strip()]
    t, lines, buf, raw, held = 0.0, [], "", "", ""
    for ev in events:
        t = t + ev[0] if header.get("version") == 3 else ev[0]  # v3: intervals, v2: absolute times
        if ev[1] != "o":
            continue
        data = held + ev[2]
        cut = re.search(r"\x1b(\[[0-9;?]*)?$", data)  # an escape split across two events: finish it next time
        held, data = (data[cut.start():], data[:cut.start()]) if cut else ("", data)
        for part in re.split(r"(\x1b\[[0-9;]*m)", data):
            if re.fullmatch(r"\x1b\[[0-9;]*m", part):  # colour: keep; cursor moves fall to ANSI.sub below
                raw += part
                continue
            for ch in ANSI.sub("", part):
                if ch == "\n":
                    lines.append((t, buf.expandtabs(8), raw))
                    buf, raw = "", ""
                elif ch == "\r":
                    pass  # \r\n endings; progress redraws are rare in magnest
                else:
                    buf += ch
                    raw += ch
    if buf.strip():
        lines.append((t, buf.expandtabs(8), raw))
    return lines


SGR = re.compile(r"\x1b\[([0-9;]*)m")


BASIC = ["#000000", "#cd0000", "#00cd00", "#cdcd00", "#0000ee", "#cd00cd", "#00cdcd", "#e5e5e5",
         "#7f7f7f", "#ff0000", "#00ff00", "#ffff00", "#5c5cff", "#ff00ff", "#00ffff", "#ffffff"]


def xterm(n):
    """xterm-256 index → hex."""
    if n < 16:
        return BASIC[n]
    if n >= 232:
        v = 8 + (n - 232) * 10
        return f"#{v:02x}{v:02x}{v:02x}"
    n -= 16
    lv = [0, 95, 135, 175, 215, 255]
    return "#" + "".join(f"{lv[c]:02x}" for c in (n // 36, n // 6 % 6, n % 6))


def cells(raw):
    """[(char, fg, bg)] for one line that may carry truecolor or 256-colour SGR codes."""
    out, fg, bg, pos = [], None, None, 0
    for m in SGR.finditer(raw + "\x1b[m"):
        out += [(c, fg, bg) for c in raw[pos:m.start()]]
        pos = m.end()
        p = [int(x) for x in m.group(1).split(";") if x] or [0]
        i = 0
        while i < len(p):
            c, k = None, p[i]
            if k == 0:
                fg = bg = None
            elif k == 39:
                fg = None
            elif k == 49:
                bg = None
            elif 30 <= k <= 37 or 90 <= k <= 97:
                fg = BASIC[k - 30 if k < 90 else k - 82]
            elif 40 <= k <= 47 or 100 <= k <= 107:
                bg = BASIC[k - 40 if k < 100 else k - 92]
            elif k in (38, 48) and p[i + 1:i + 2] == [2] and len(p) >= i + 5:
                c, i = "#%02x%02x%02x" % tuple(p[i + 2:i + 5]), i + 4
            elif k in (38, 48) and p[i + 1:i + 2] == [5] and len(p) >= i + 3:
                c, i = xterm(p[i + 2]), i + 2
            if c:
                fg, bg = (c, bg) if k == 38 else (fg, c)
            i += 1
    return out


def pixel_row(raw, y, h):
    """A banner row as crisp rects: ▀ top half, ▄ bottom half, █ full; other characters stay text."""
    parts, text = [], []
    for i, (ch, fg, bg) in enumerate(cells(raw)):
        x = X0 + i * CW
        if ch in "▀▄█":
            top, bot = {"▀": (fg, bg), "▄": (bg, fg), "█": (fg, fg)}[ch]
            for col, dy in ((top, 0), (bot, h / 2)):
                if col:
                    parts.append(f'<rect x="{x:.2f}" y="{y + dy:.2f}" width="{CW + 0.05:.2f}" height="{h / 2 + 0.05:.2f}" fill="{col}"/>')
        elif ch != " ":
            text.append((i, ch))
    if text:  # e.g. the tagline beside the sediment
        start = text[0][0]
        parts.append(f'<text x="{X0 + start * CW:.2f}" y="{y + h - 4:.2f}" fill="{FG}" xml:space="preserve">'
                     f'{esc(plain_from(raw)[start:].rstrip())}</text>')
    return "".join(parts)


def plain_from(raw):
    return "".join(c for c, _, _ in cells(raw))


TOKEN = re.compile(
    r"(?P<tag>\b[a-z0-9-]+:[a-z0-9.+@-]+\b)"
    r"|(?P<repo>\b[\w.-]+/[\w.-]+\b)"
    r"|(?P<sha>\b[0-9a-f]{7,40}\b)"
    r"|(?P<ok>^(ok|cloned|updated)\b)"
    r"|(?P<dim>←.*$|\(.*?\))"
)
COLORS = {"tag": "#7dcfff", "repo": "#e0af68", "sha": DIM, "ok": "#9ece6a", "dim": DIM}


def spans(text):
    out, pos = [], 0
    for m in TOKEN.finditer(text):
        if m.start() > pos:
            out.append((text[pos:m.start()], FG))
        out.append((m.group(0), COLORS[m.lastgroup]))
        pos = m.end()
    if pos < len(text):
        out.append((text[pos:], FG))
    return out


def tspans(parts, bold=False):
    b = ' font-weight="700"' if bold else ""
    return "".join(f'<tspan fill="{c}"{b}>{esc(s)}</tspan>' for s, c in parts)


def render():
    casts = [read_cast(os.path.join(CASTS, f"{i:02}.cast")) for i in range(len(STEPS))]
    items, y, t = [], Y0, 0.4  # items: (kind, y, t, payload)
    for cmd, out in zip(STEPS, casts):
        t_type = t + 0.35
        t_enter = t_type + len(cmd) / 22
        items.append(("cmd", y, (t, t_type, t_enter), cmd))
        y += LH
        if out:
            t0 = out[0][0]
            span = max(out[-1][0] - t0, 1e-6)
            k = min(1.0, STEP_OUT / span)
            banner_rows = sum(1 for _, x, _ in out if any(c in x for c in "▀▄█")) if cmd.startswith("magnest --help") else 0
            for j, (lt, text, raw) in enumerate(out):
                text = text.rstrip()
                if len(text) > COLS:
                    text = text[:COLS - 1] + "…"
                kind = "banner" if j < banner_rows else "out"
                items.append((kind, y, t_enter + 0.25 + (lt - t0) * k, raw if kind == "banner" else text))
                y += BH if kind == "banner" else LH
            t = items[-1][2] + PAUSE
        else:
            t = t_enter + PAUSE
        y += 4
    items.append(("idle", y, t, ""))
    total = t + 3.0
    H = y + 26

    kt = lambda s: f"{min(max(s / total, 0), 1):.4f}"
    show = lambda s: (f'<animate attributeName="opacity" values="0;1" keyTimes="0;{kt(s)}" calcMode="discrete" '
                      f'dur="{total:.2f}s" repeatCount="indefinite"/>')
    pw = sum(len(s) for s, _ in PROMPT) * CW
    body = []
    for n, (kind, yy, tt, text) in enumerate(items):
        if kind == "cmd":
            t0, t1, t2 = tt
            full = len(text) * CW + 4
            body.append(f'<clipPath id="c{n}"><rect x="{X0 + pw:.1f}" y="{yy - 15}" height="{LH}" width="0">'
                        f'<animate attributeName="width" values="0;0;{full:.1f};{full:.1f}" '
                        f'keyTimes="0;{kt(t1)};{kt(t2)};1" dur="{total:.2f}s" repeatCount="indefinite"/></rect></clipPath>')
            body.append(f'<text x="{X0}" y="{yy}" opacity="0" xml:space="preserve">{tspans(PROMPT)}{show(t0)}</text>')
            body.append(f'<text x="{X0 + pw:.1f}" y="{yy}" fill="{FG}" clip-path="url(#c{n})" '
                        f'xml:space="preserve">{esc(text)}</text>')
            body.append(f'<rect y="{yy - 13}" width="{CW:.1f}" height="16" fill="{FG}" opacity="0">'
                        f'<animate attributeName="x" values="{X0 + pw:.1f};{X0 + pw:.1f};{X0 + pw + full - 4:.1f};'
                        f'{X0 + pw + full - 4:.1f}" keyTimes="0;{kt(t1)};{kt(t2)};1" dur="{total:.2f}s" '
                        f'repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;0" '
                        f'keyTimes="0;{kt(t0)};{kt(t2 + 0.3)}" calcMode="discrete" dur="{total:.2f}s" '
                        f'repeatCount="indefinite"/></rect>')
        elif kind == "banner":
            body.append(f'<g opacity="0" shape-rendering="crispEdges">{show(tt)}{pixel_row(text, yy - 13, BH)}</g>')
        elif kind == "out":
            body.append(f'<text x="{X0}" y="{yy}" opacity="0" xml:space="preserve">{tspans(spans(text))}{show(tt)}</text>')
        else:  # idle prompt, blinking cursor
            body.append(f'<text x="{X0}" y="{yy}" opacity="0" xml:space="preserve">{tspans(PROMPT)}{show(tt)}</text>')
            body.append(f'<rect x="{X0 + pw:.1f}" y="{yy - 13}" width="{CW:.1f}" height="16" fill="{FG}" opacity="0">'
                        f'{show(tt)}<animate attributeName="fill-opacity" values="1;0;1" dur="1.1s" '
                        f'repeatCount="indefinite"/></rect>')

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="magnest in a terminal (recorded with asciinema): {esc("; ".join(STEPS))}">
<defs>
  <filter id="sh" x="-5%" y="-5%" width="110%" height="120%"><feDropShadow dx="0" dy="8" stdDeviation="10" flood-opacity=".35"/></filter>
</defs>
<rect x="6" y="4" width="{W - 12}" height="{H - 14}" rx="12" fill="#1a1b26" stroke="#2a2e42" filter="url(#sh)"/>
<path d="M6 16 a12 12 0 0 1 12 -12 h{W - 36} a12 12 0 0 1 12 12 v22 h-{W - 12} z" fill="#16161e"/>
<line x1="6" x2="{W - 6}" y1="38" y2="38" stroke="#2a2e42"/>
<circle cx="28" cy="21" r="6.5" fill="#ff5f57"/><circle cx="49" cy="21" r="6.5" fill="#febc2e"/><circle cx="70" cy="21" r="6.5" fill="#28c840"/>
<text x="{W / 2}" y="26" text-anchor="middle" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="13" fill="#787c99">zsh — ~/refs — {COLS}×{ROWS}</text>
<g font-family="{FONT}" font-size="14">
{chr(10).join(body)}
</g>
</svg>
'''
    with open(os.path.join(HERE, "terminal.svg"), "w") as f:
        f.write(svg)
    print(f"terminal.svg: {len(items)} rows, {total:.1f}s loop, {H}px tall")


def read_cast_text(s):
    """The raw line read_cast keeps for one output event (used by check)."""
    import tempfile
    with tempfile.NamedTemporaryFile("w", suffix=".cast", delete=False) as f:
        f.write(json.dumps({"version": 3}) + "\n" + json.dumps([0.1, "o", s]) + "\n")
    return read_cast(f.name)[0][2]


def check():
    c = cells("\x1b[38;2;47;211;193m\x1b[48;2;37;87;201m▀\x1b[0m \x1b[38;5;45m▄\x1b[0mok")
    assert c[0] == ("▀", "#2fd3c1", "#2557c9"), c[0]
    assert c[1] == (" ", None, None) and c[2] == ("▄", "#00d7ff", None) and c[3] == ("o", None, None), c
    assert xterm(232) == "#080808" and xterm(16) == "#000000" and xterm(1) == "#cd0000"
    assert cells("\x1b[31m\x1b[44mx\x1b[39my\x1b[49mz\x1b[38mq") == [
        ("x", "#cd0000", "#0000ee"), ("y", None, "#0000ee"), ("z", None, None), ("q", None, None)]
    assert read_cast_text("\x1b[0G\x1b[2K\x1b[38;2;1;2;3m▀\x1b[0m\n") == "\x1b[38;2;1;2;3m▀\x1b[0m"
    assert 'fill="#2fd3c1"' in pixel_row("\x1b[38;2;47;211;193m█\x1b[0m tag", 0, 17)
    print("ok")


if __name__ == "__main__":
    check() if "--check" in sys.argv else record() if "--record" in sys.argv else render()
