#!/usr/bin/env python3
"""Dry-run plan for the Heartwood November 2026 SWMS pack.

Official PDFs are not in this repository. Point --dir at a folder outside git
that holds the seven fully signed HEW-SWMS-001 to 007 files. Default is a dry
run: print the backup plan and how the files would be split into swmsChunks.
Nothing is written.

--apply is refused. APPLY_SWMS_CHUNKS does not enable a write. The apply path
is not implemented, so this script cannot write production.
"""

from __future__ import annotations

import argparse
import base64
import os
import sys

SWMS_VERSION = "2026-11"
CHUNK_CHARS = 700_000

# Official filenames emailed to Coral Homes on 26 Nov 2026, catalogue order.
OFFICIAL_FILES = [
    ("HEW-SWMS-001_Powered_Mobile_Plant_Operation_Rev03_2026-11-25.pdf", "mobile-plant"),
    ("HEW-SWMS-002_Excavation_Earthworks_and_Trenching_Rev01_2026-11-25.pdf", "excavation-earthworks"),
    ("HEW-SWMS-003_Working_Near_Roads_and_Traffic_Rev03_2026-11-25.pdf", "working-near-roads"),
    ("HEW-SWMS-004_Work_Near_Underground_and_Overhead_Services_Rev03_2026-11-25.pdf", "electrical"),
    ("HEW-SWMS-005_Working_with_Silica_Rev04_2026-11-25.pdf", "working-with-silica"),
    ("HEW-SWMS-006_Hazardous_Substances_Management_Rev03_2026-11-25.pdf", "hazardous-substances"),
    ("HEW-SWMS-007_Site_Cleaning_Rev01_2026-11-25.pdf", "site-cleaning"),
]


def chunk_count(raw: bytes) -> int:
    b64 = base64.b64encode(raw).decode("ascii")
    if not b64:
        return 0
    return (len(b64) + CHUNK_CHARS - 1) // CHUNK_CHARS


def plan(directory: str):
    rows = []
    for name, swms_id in OFFICIAL_FILES:
        path = os.path.join(directory, name)
        row = {"file": name, "id": swms_id, "version": SWMS_VERSION}
        if not os.path.isfile(path):
            row["state"] = "missing"
            rows.append(row)
            continue
        raw = open(path, "rb").read()
        row["bytes"] = len(raw)
        if not raw.startswith(b"%PDF-"):
            row["state"] = "not-pdf"
            rows.append(row)
            continue
        n = chunk_count(raw)
        row["state"] = "ok"
        row["chunks"] = n
        row["docs"] = [f"swmsChunks/{swms_id}_{i}" for i in range(n)]
        rows.append(row)
    return rows


def print_backup():
    print("Backup plan (do this before any later apply, and only with Alex's go-ahead):")
    print("  1. Export the existing swmsChunks collection to a local JSON backup.")
    print("  2. Keep that backup, and the official PDFs, outside git.")
    print(f"  3. A later apply would write version {SWMS_VERSION} chunks of {CHUNK_CHARS} base64 characters")
    print("     only after that backup. Each document is swmsChunks/<id>_<k> with fields")
    print("     file, k, data and version.")
    print("  This script does not export, write, or delete anything. Nothing written.")


def print_plan(directory: str, rows):
    print(f"SWMS chunk dry-run · version {SWMS_VERSION} · chunk size {CHUNK_CHARS} base64 characters")
    print(f"Directory: {directory}")
    print_backup()
    for row in rows:
        if row["state"] == "missing":
            print(f"  MISSING  {row['id']}  <=  {row['file']}")
        elif row["state"] == "not-pdf":
            print(f"  NOT-PDF  {row['id']}  <=  {row['file']}  ({row['bytes']} bytes)")
        else:
            print(
                f"  OK       {row['id']}  <=  {row['file']}  "
                f"{row['bytes']} bytes  {row['chunks']} chunk(s)  version {row['version']}"
            )
            for doc in row["docs"]:
                print(f"           {doc}  file={row['id']} version={SWMS_VERSION}")


def refuse_apply():
    print("Refusing --apply. The apply path is not implemented.", file=sys.stderr)
    print("APPLY_SWMS_CHUNKS does not enable a write in this change.", file=sys.stderr)
    print("This script does not write production.", file=sys.stderr)
    guard = os.environ.get("APPLY_SWMS_CHUNKS")
    if guard:
        print("APPLY_SWMS_CHUNKS is set and is still ignored.", file=sys.stderr)
    else:
        print("APPLY_SWMS_CHUNKS is not set.", file=sys.stderr)
    raise SystemExit(2)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Dry-run plan for Heartwood SWMS chunks. Does not write.")
    parser.add_argument("--dir", default="", help="Folder of official PDFs, outside the git repo")
    parser.add_argument("--apply", action="store_true", help="Refused. Apply is not implemented.")
    args = parser.parse_args(argv)
    if args.apply:
        refuse_apply()
    if args.dir:
        rows = plan(args.dir)
        print_plan(args.dir, rows)
    else:
        rows = [{"file": name, "id": swms_id, "version": SWMS_VERSION, "state": "missing"} for name, swms_id in OFFICIAL_FILES]
        print_plan("(no --dir given; filenames only)", rows)
    return 0


if __name__ == "__main__":
    sys.exit(main())
