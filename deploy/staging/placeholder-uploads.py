"""Copy an uploads tree as placeholders for staging.

Every real file is replaced by a small placeholder of the same type, and
employee folder names ("<n>-<Name>") become "<n>-employee" — the same rule
anonymize.sql applies to storage keys, so links in staging still resolve.
macOS "._*" metadata files are dropped.

usage: python3 -I placeholder-uploads.py SRC DEST
"""
import base64
import os
import re
import sys

SRC, DEST = sys.argv[1], sys.argv[2]
FOLDER = re.compile(r"^([0-9]+)-.+$")

PDF = (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
       b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n"
       b"4 0 obj<</Length 58>>stream\nBT /F1 24 Tf 72 760 Td (Staging placeholder document) Tj ET\nendstream endobj\n"
       b"5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
JPG = base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/"
    "wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==")


def placeholder(name: str) -> bytes:
    ext = os.path.splitext(name)[1].lower()
    if ext == ".pdf":
        return PDF
    if ext == ".png":
        return PNG
    if ext in (".jpg", ".jpeg"):
        return JPG
    return b"STAGING PLACEHOLDER - original content removed\n"


count = 0
for root, dirs, files in os.walk(SRC):
    rel = os.path.relpath(root, SRC)
    parts = [] if rel == "." else [FOLDER.sub(r"\1-employee", p) for p in rel.split(os.sep)]
    out_dir = os.path.join(DEST, *parts)
    os.makedirs(out_dir, exist_ok=True)
    for f in files:
        if f.startswith("._") or f == ".DS_Store":
            continue
        with open(os.path.join(out_dir, f), "wb") as fh:
            fh.write(placeholder(f))
        count += 1
print(f"placeholders written: {count}")
