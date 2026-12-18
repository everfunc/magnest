#!/usr/bin/env python3
"""Render a walkthrough whiteboard spec (JSON) into an Obsidian Excalidraw note.

Usage: python3 whiteboard.py spec.json out.excalidraw.md [--library data.json] [--preview elements.json]

Spec shape:
{
  "title": "...", "subtitle": "...", "link": "note-name-without-ext",
  "tiers": [                                   # read top to bottom, one per report section
    {"title": "II · Technology (sections 8 to 18)",
     "rows": [[{"id": "web", "label": "Web\\nReact 19", "kind": "client", "icon": "Client"}], ...]}
  ],
  "arrows": [["web", "server", "optional label", "dashed?"]]
}
kind -> colour: core, client, agent, data, risk, infra, owner.
Icons are optional and come from the Excalidraw plugin library (library2.libraryItems[].name).
"""
import hashlib, json, random, string, sys

KIND = {"core": "#ffd43b", "client": "#a5d8ff", "agent": "#d0bfff", "data": "#b2f2bb",
        "risk": "#ffc9c9", "infra": "#e9ecef", "owner": "#fff3bf"}
LEGEND = [("core", "core"), ("client", "client"), ("agent", "agent"), ("data", "data"),
          ("infra", "infra"), ("risk", "risk")]
FONT, CHAR_W, LINE_H = 20, 11.5, 26          # Excalifont at 20px
CANVAS_W, GAP_X, GAP_Y, TIER_GAP = 1800, 70, 90, 120
EL, BOX = [], {}
rnd = lambda: random.randint(1, 2**31)
_ALNUM = string.ascii_letters + string.digits


def nid(key):  # Obsidian Excalidraw needs 8 alphanumeric chars for block refs
    h = int(hashlib.sha1(key.encode()).hexdigest(), 16)
    return "".join(_ALNUM[(h >> (6 * i)) % 62] for i in range(8))


def base(key, type, x, y, w, h, **kw):
    e = dict(id=nid(key), type=type, x=x, y=y, width=w, height=h, angle=0, strokeColor="#1e1e1e",
             backgroundColor="transparent", fillStyle="solid", strokeWidth=2, strokeStyle="solid",
             roughness=1, opacity=100, groupIds=[], frameId=None, roundness=None, seed=rnd(),
             version=1, versionNonce=rnd(), isDeleted=False, boundElements=[], updated=1,
             link=None, locked=False)
    e.update(kw)
    EL.append(e)
    return e


def text(key, x, y, s, size=FONT, container=None, align="left", color="#1e1e1e"):
    lines = s.split("\n")
    w, h = max(map(len, lines)) * size * 0.575, len(lines) * size * 1.25
    if container:
        x = container["x"] + (container["width"] - w) / 2
        y = container["y"] + (container["height"] - h) / 2
    return base(key, "text", x, y, w, h, text=s, originalText=s, rawText=s, fontSize=size,
                fontFamily=5, textAlign=align, verticalAlign="middle", lineHeight=1.25,
                containerId=container and container["id"], autoResize=True, strokeColor=color)


def size_of(label, size=FONT):
    lines = label.split("\n")
    return max(200, max(map(len, lines)) * CHAR_W * size / FONT + 50), len(lines) * LINE_H * size / FONT + 44


def box(b, x, y, w, h):
    shape = "ellipse" if b.get("shape") == "ellipse" else "rectangle"
    e = base(b["id"], shape, x, y, w, h, backgroundColor=KIND[b.get("kind", "core")],
             roundness={"type": 3}, strokeStyle="dashed" if b.get("kind") == "risk" else "solid")
    t = text(b["id"] + ":t", 0, 0, b["label"], b.get("size", FONT), container=e, align="center")
    e["boundElements"].append({"type": "text", "id": t["id"]})
    BOX[b["id"]] = e


def edge(a, b):
    ax, ay = a["x"] + a["width"] / 2, a["y"] + a["height"] / 2
    bx, by = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    dx, dy = bx - ax, by - ay
    s = min(abs(a["width"] / 2 / dx) if dx else 1e9, abs(a["height"] / 2 / dy) if dy else 1e9)
    return ax + dx * s, ay + dy * s


def arrow(src, dst, label=None, dashed=False):
    A, B = BOX[src], BOX[dst]
    (x1, y1), (x2, y2) = edge(A, B), edge(B, A)
    key = f"{src}->{dst}"
    color = "#1971c2" if dashed else "#1e1e1e"
    e = base(key, "arrow", x1, y1, x2 - x1, y2 - y1, points=[[0, 0], [x2 - x1, y2 - y1]],
             startBinding={"elementId": A["id"], "focus": 0, "gap": 6},
             endBinding={"elementId": B["id"], "focus": 0, "gap": 6}, startArrowhead=None,
             endArrowhead="arrow", roundness={"type": 2}, lastCommittedPoint=None,
             strokeStyle="dashed" if dashed else "solid", strokeColor=color)
    A["boundElements"].append({"type": "arrow", "id": e["id"]})
    B["boundElements"].append({"type": "arrow", "id": e["id"]})
    if label:
        t = text(key + ":l", 0, 0, label, 16, container=e, align="center", color=color)
        t["x"], t["y"] = x1 + (x2 - x1) / 2 - t["width"] / 2, y1 + (y2 - y1) / 2 - t["height"] / 2
        e["boundElements"].append({"type": "text", "id": t["id"]})


def icon(items, name, box_id, h=56):
    src = [e for e in items[name] if e["type"] != "text" and not e.get("isDeleted")]
    x0, y0 = min(e["x"] for e in src), min(e["y"] for e in src)
    W = max(e["x"] + e["width"] for e in src) - x0
    k = h / (max(e["y"] + e["height"] for e in src) - y0)
    b = BOX[box_id]
    ox, oy, g = b["x"] + b["width"] - W * k - 8, b["y"] - h - 4, nid("group:" + box_id)
    for n, e in enumerate(src):
        e = json.loads(json.dumps(e))
        e.update(id=nid(f"icon:{box_id}:{n}"), x=ox + (e["x"] - x0) * k, y=oy + (e["y"] - y0) * k,
                 width=e["width"] * k, height=e["height"] * k, groupIds=[g], frameId=None,
                 boundElements=[], containerId=None, startBinding=None, endBinding=None,
                 seed=rnd(), versionNonce=rnd())
        if "points" in e:
            e["points"] = [[px * k, py * k] for px, py in e["points"]]
        EL.append(e)


def wrap(row):
    """Split a row that is wider than the canvas into several rows."""
    out, cur, width = [], [], 0
    for b in row:
        w = size_of(b["label"], b.get("size", FONT))[0]
        if cur and width + GAP_X + w > CANVAS_W:
            out.append(cur)
            cur, width = [], 0
        width += (GAP_X if cur else 0) + w
        cur.append(b)
    return out + [cur] if cur else out


def render(spec, library=None):
    text("title", 0, 0, spec["title"], 40)
    text("subtitle", 0, 60, spec.get("subtitle", ""), 22, color="#495057")
    lx = 0
    for kind, name in LEGEND:  # colour legend
        base("legend:" + kind, "rectangle", lx, 110, 28, 28, backgroundColor=KIND[kind], roundness={"type": 3})
        text("legend:t:" + kind, lx + 36, 112, name, 18)
        lx += 60 + len(name) * 11
    y = 200
    for ti, tier in enumerate(spec["tiers"]):
        top = y
        y += 125
        for row in (r for rows in tier["rows"] for r in wrap(rows)):
            sizes = [size_of(b["label"], b.get("size", FONT)) for b in row]
            h = max(s[1] for s in sizes)
            x = (CANVAS_W - sum(s[0] for s in sizes) - GAP_X * (len(row) - 1)) / 2
            for b, (w, _) in zip(row, sizes):
                box(b, x, y, w, h)
                x += w + GAP_X
            y += h + GAP_Y
        bottom = y - GAP_Y + 50
        region = base(f"tier:{ti}", "rectangle", -40, top, CANVAS_W + 80, bottom - top,
                      backgroundColor="#f8f9fa", strokeStyle="dashed", strokeColor="#adb5bd",
                      roundness={"type": 3}, opacity=60)
        EL.insert(0, EL.pop())  # regions behind boxes
        text(f"tier:{ti}:t", -16, top + 18, tier["title"], 28)
        y = bottom + TIER_GAP
    for a in spec.get("arrows", []):
        arrow(a[0], a[1], a[2] if len(a) > 2 else None, len(a) > 3 and a[3] == "dashed")
    if library:
        items = {i.get("name"): i["elements"] for i in json.load(open(library))["library2"]["libraryItems"]}
        for tier in spec["tiers"]:
            for row in tier["rows"]:
                for b in row:
                    if b.get("icon") and b["icon"] in items:
                        icon(items, b["icon"], b["id"])
    ids = [e["id"] for e in EL]
    assert len(ids) == len(set(ids)), "duplicate ids"


def to_note(spec):
    doc = {"type": "excalidraw", "version": 2,
           "source": "https://github.com/zsviczian/obsidian-excalidraw-plugin",
           "elements": EL, "appState": {"viewBackgroundColor": "#ffffff", "gridSize": None}, "files": {}}
    texts = "\n\n".join(f"{e['text']}  ^{e['id']}" for e in EL if e["type"] == "text")
    link = f"Walkthrough: [[{spec['link']}]]\n\n" if spec.get("link") else ""
    return (f"---\n\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n\n---\n"
            f"==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠==\n\n{link}"
            f"# Excalidraw Data\n\n## Text Elements\n{texts}\n\n%%\n## Drawing\n```json\n"
            f"{json.dumps(doc, ensure_ascii=False, indent=1)}\n```\n%%\n")


if __name__ == "__main__":
    args = sys.argv[1:]
    lib = args[args.index("--library") + 1] if "--library" in args else None
    spec = json.load(open(args[0]))
    render(spec, lib)
    open(args[1], "w").write(to_note(spec))
    if "--preview" in args:  # elements only, for a headless render check
        json.dump({"elements": EL}, open(args[args.index("--preview") + 1], "w"))
    print(len(EL), "elements")
