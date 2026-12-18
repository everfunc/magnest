#!/usr/bin/env python3
"""Gate a walkthrough report before delivery.

Usage: python3 check_report.py report.md /path/to/repo
Exit 1 on any failure. Report language (en, vi) is detected from the Part I heading. Checks: parts and numbered sections 0..39, opening sentences, Part III shape,
owner section length, dashes, puffery, footnotes, cited paths, leftovers.
"""
import os, re, sys

# Structural labels per report language; the language is detected from the "Part I." heading.
LABELS = {
    "en": {"parts": ["Part I.", "Part II.", "Part III.", "Part IV.", "Part V."],
           "shape": ["What exists.", "How.", "Why.", "Harness."], "na": "Not applicable:"},
    "vi": {"parts": ["Phần I.", "Phần II.", "Phần III.", "Phần IV.", "Phần V."],
           "shape": ["Có gì.", "Cách làm.", "Vì sao.", "Harness."], "na": "Không áp dụng:"},
}
LAST = 39
PART3 = range(19, 29)
PUFFERY = ["pivotal", "crucial", "seamless", "robust", "leverage", "testament", "delve", "game-changing",
           "đóng vai trò", "then chốt", "nổi bật", "mạnh mẽ", "toàn diện", "vượt trội", "đột phá", "tuyệt vời"]
SKIP_DIRS = {".git", "node_modules", "dist", "build", ".next", "target"}


def sections(text):
    """{number: body} for '### N. title' headings; body runs to the next heading of level 2 or 3."""
    out, parts = {}, re.split(r"^(#{2,3} .*)$", text, flags=re.M)
    for i in range(1, len(parts), 2):
        m = re.match(r"### (\d+)\. ", parts[i])
        if m:
            out[int(m.group(1))] = parts[i + 1]
    return out


def main(report, repo):
    text = open(report, encoding="utf-8").read()
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    errors = []
    lang = next((k for k, v in LABELS.items() if re.search(rf"^## {re.escape(v['parts'][0])}", text, re.M)), "en")
    PARTS, SHAPE, NA = LABELS[lang]["parts"], LABELS[lang]["shape"], LABELS[lang]["na"]

    found_parts = [p for p in PARTS if re.search(rf"^## {re.escape(p)}", text, re.M)]
    if found_parts != PARTS:
        errors.append(f"parts must be {PARTS}, got {found_parts}")
    secs = sections(text)
    if sorted(secs) != list(range(LAST + 1)):
        missing = sorted(set(range(LAST + 1)) - set(secs))
        errors.append(f"numbered sections must be 0..{LAST}; missing {missing}")

    for n, body in secs.items():
        lines = [l for l in body.splitlines() if l.strip()]
        if not lines:
            errors.append(f"section {n} is empty")
            continue
        if lines[0].startswith(NA):
            continue
        if 1 <= n < LAST and not (lines[0].startswith("**") and lines[0].rstrip().endswith("**")):
            errors.append(f"section {n} must open with one bold conclusion sentence")
        if n in PART3:
            for label in SHAPE:
                if not re.search(rf"^{re.escape(label)}", body, re.M):
                    errors.append(f"section {n} lacks the '{label}' paragraph")
    if LAST in secs and len([l for l in secs[LAST].splitlines() if l.strip()]) > 5:
        errors.append(f"section {LAST} (owner) longer than 5 lines")

    for n, line in enumerate(text.splitlines(), 1):
        if re.search("[\u2014\u2013]", line):
            errors.append(f"line {n}: em/en dash")
        low = line.lower()
        for w in PUFFERY:
            if w in low:
                errors.append(f"line {n}: puffery '{w}'")
        if re.search(r"\b(TODO|TBD)\b", line):
            errors.append(f"line {n}: leftover TODO/TBD")
        if "**" in line and not (line.startswith("**") and line.rstrip().endswith("**")):
            errors.append(f"line {n}: bold inside running text")

    used = set(re.findall(r"\[\^([\w-]+)\](?!:)", text))
    defined = set(re.findall(r"^\[\^([\w-]+)\]:", text, re.M))
    errors += [f"footnote [^{f}] used but not defined" for f in sorted(used - defined)]
    errors += [f"footnote [^{f}] defined but never used" for f in sorted(defined - used)]

    rels = []
    for root, dirs, files in os.walk(repo):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        rels += [os.path.relpath(os.path.join(root, f), repo) for f in files]
        rels += [os.path.relpath(os.path.join(root, d), repo) for d in dirs]
    pattern = r"`([\w@./-]+\.(?:md|ts|tsx|js|mjs|cjs|json|jsonc|yml|yaml|toml|go|py|rs|td|css|astro|mdx|mjs|cjs|sh|txt))(?::[\d-]+)?`"
    for p in sorted(set(re.findall(pattern, text))):
        p = p.lstrip("@")  # `@AGENTS.md` style includes
        if os.path.exists(os.path.join(repo, p)) or any(r == p or r.endswith("/" + p) for r in rels):
            continue
        errors.append(f"cited path not found in repo: {p}")

    for e in errors:
        print("FAIL", e)
    print("ok" if not errors else f"{len(errors)} problem(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:3]))
