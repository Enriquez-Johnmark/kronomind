# A Python worker reads documents and posts their text to the API

Status: accepted, by the owner on 2026-12-22, in advance: the owner accepted the author's recommendations in `grilling` rounds 1 to 3 of EPIC-19 before this record was written ("yes to all"). The libraries were chosen by the author from the research and the spike below.

REQ-33 asks for a Python worker that turns PDF files and scans into text. It lives in `workers/documents/`, outside the TypeScript workspace, and is a client of the HTTP API ([ADR 0043](0043-a-document-version-is-one-source-remembered-over-the-api.md)): it reads one file, posts its text to `POST /n/:namespace/documents` with its own caller token, and holds no rule about facts. It never opens the database, so every write still goes through `commit` ([ADR 0009](0009-one-commit-writes-everything.md)).

1. **Python 3.14, managed by uv with a hashed lock.** 3.14 is in bugfix support and cached on both CI runners; `uv.lock` records a hash for every package, and `uv sync --locked` fails on a stale lock.
2. **pypdf reads a text layer; tesserocr reads images.** pypdf is BSD-3-Clause and pure Python. tesserocr is MIT, and its wheels bundle Tesseract and Leptonica, so neither CI nor a developer installs a system package. The English data, `eng.traineddata` from tessdata_fast (Apache-2.0), is downloaded once and checked against a pinned SHA-256.
3. **A PDF page with no text layer is read by OCR of its images**, which pypdf extracts; an image file is read by OCR directly. The kind of the source says which happened.
4. **Standard library only beyond those two, and pillow.** The request is sent with `urllib`, and the tests use `unittest`; ruff is the one development dependency, for format and lint. *Amended by the author in FL-144:* pillow is a third runtime dependency, pinned beside them. tesserocr takes a pillow image, and pypdf gives a PDF's images as pillow images, so neither reads an image without it; the spike already installed it.
5. **Its own check, in its own CI job,** beside `pnpm check`, on Linux and macOS arm64. Nothing in the TypeScript packages imports from it.
6. **The address and the token come from the environment**, never from arguments, so a token does not reach the shell history or a process listing.

## Why

- A worker that only posts text keeps the TypeScript side the one place with rules about facts, and makes the worker a caller like any other, attributed and kept to its namespace.
- Wheels that carry the OCR engine make the check the same on a laptop and on both runners.

## Alternatives rejected

- **PyMuPDF.** AGPL-3.0, and its 2.3 wheel requires onnxruntime and numpy.
- **pytesseract or OCRmyPDF.** Both need the Tesseract binary installed outside pip; OCRmyPDF needs Ghostscript too.
- **RapidOCR.** Apache-2.0 and pip-only, but it brings onnxruntime, OpenCV and numpy for a page of letters.
- **PDF and OCR in TypeScript.** REQ-33 names Python, and the PDF and OCR tools of record are Python's.
- **A queue or a watched directory.** Both need a service or a shared disk; the API already authenticates, partitions and records.

## Evidence

[`spikes/documents`](../../../spikes/documents/README.md), on 2026-12-22 on Linux x64 with CPython 3.14.6 and Tesseract 5.5.4 inside tesserocr 2.13.0: a text layer read exactly in 3 to 14 ms; a scanned page and the same page as an image-only PDF read in about 140 to 160 ms, with three of four lines exact and the dose, the dates and the allergy exact. On macOS arm64, in CI's `spikes` job (run 340), the result was the same: the text layer exact in 12 ms, and each scan three of four lines exact, with the same word misread, in about 240 ms. The worker's own check and its run against the API passed on both runners in CI's `worker` job (run 339).
