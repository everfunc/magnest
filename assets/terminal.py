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
    "magnest --help | head -7",
    "magnest clone effect-ts/effect",
    "magnest tag alchemy-run/alchemy --dry-run",
    "magnest validate",
]
COLS, ROWS = 100, 30

W, CW, LH, X0, Y0 = 900, 8.45, 20, 22, 66  # width, char width, line height, margins
FONT = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace"
PROMPT = [("~/refs", "#7dcfff"), (" ❯ ", "#bb9af7")]
FG, DIM = "#c0caf5", "#565f89"
STEP_OUT = 1.4  # seconds an output burst may take on screen
PAUSE = 1.3  # between a step's last line and the next prompt


def record():
    os.makedirs(CASTS, exist_ok=True)
    for i, cmd in enumerate(STEPS):
        out = os.path.join(CASTS, f"{i:02}.cast")
        subprocess.run(["asciinema", "rec", "--headless", "--overwrite", "--window-size", f"{COLS}x{ROWS}",
                        "--idle-time-limit", "1", "-c", cmd, out], check=True)
        print(f"recorded {out}")


ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[()][0-9A-Za-z]")


def read_cast(path):
    """[(seconds_from_start, line)] for every completed output line of one recording."""
    with open(path) as f:
        header = json.loads(f.readline())
        events = [json.loads(l) for l in f if l.strip()]
    t, lines, buf = 0.0, [], ""
    for ev in events:
        t = t + ev[0] if header.get("version") == 3 else ev[0]  # v3: intervals, v2: absolute times
        if ev[1] != "o":
            continue
        for ch in ANSI.sub("", ev[2]):
            if ch == "\n":
                lines.append((t, buf.expandtabs(8)))
                buf = ""
            elif ch == "\r":
                pass  # \r\n endings; progress redraws are rare in magnest
            else:
                buf += ch
    if buf.strip():
        lines.append((t, buf.expandtabs(8)))
    return lines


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
            banner_rows = sum(1 for _, x in out if any(c in x for c in "▀▄█")) if cmd.startswith("magnest --help") else 0
            for j, (lt, text) in enumerate(out):
                text = text.rstrip()
                if len(text) > COLS:
                    text = text[:COLS - 1] + "…"
                kind = "banner" if j < banner_rows else "out"
                items.append((kind, y, t_enter + 0.25 + (lt - t0) * k, text))
                y += LH - (3 if kind == "banner" else 0)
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
            body.append(f'<text x="{X0 + 6}" y="{yy}" fill="url(#lol)" font-weight="700" opacity="0" '
                        f'xml:space="preserve">{esc(text)}{show(tt)}</text>')
        elif kind == "out":
            body.append(f'<text x="{X0}" y="{yy}" opacity="0" xml:space="preserve">{tspans(spans(text))}{show(tt)}</text>')
        else:  # idle prompt, blinking cursor
            body.append(f'<text x="{X0}" y="{yy}" opacity="0" xml:space="preserve">{tspans(PROMPT)}{show(tt)}</text>')
            body.append(f'<rect x="{X0 + pw:.1f}" y="{yy - 13}" width="{CW:.1f}" height="16" fill="{FG}" opacity="0">'
                        f'{show(tt)}<animate attributeName="fill-opacity" values="1;0;1" dur="1.1s" '
                        f'repeatCount="indefinite"/></rect>')

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="magnest in a terminal (recorded with asciinema): {esc("; ".join(STEPS))}">
<defs>
  <linearGradient id="lol" gradientUnits="userSpaceOnUse" x1="{X0}" y1="0" x2="{X0 + 360}" y2="0">
    <stop offset="0" stop-color="#9ece6a"/><stop offset=".35" stop-color="#7dcfff"/><stop offset=".7" stop-color="#bb9af7"/><stop offset="1" stop-color="#f7768e"/>
  </linearGradient>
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


if __name__ == "__main__":
    record() if "--record" in sys.argv else render()
