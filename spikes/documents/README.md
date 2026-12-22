# Spike: reading invented documents for EPIC-19

A throwaway check for [EPIC-19](../../docs/roadmap/epics/EPIC-19.md). It is not the implementation.

## Question

Can a small Python worker turn a PDF file with a text layer, a scanned page, and an image-only PDF into text, with libraries that are permissively licensed and install from pip alone, on Linux and on the `macos-26` runner?

Candidates were researched on 2026-12-22 from PyPI and each project's own documentation: pypdf 7.4.2 (BSD-3-Clause, pure Python), tesserocr 2.13.0 (MIT, wheels that bundle Tesseract and Leptonica), and Python 3.14, which is in bugfix support and cached on both runners. PyMuPDF was left out: AGPL-3.0, and its 2.3 wheel requires onnxruntime and numpy. The English data is `eng.traineddata` from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (Apache-2.0), downloaded on first run and pinned by its SHA-256.

## How to run

From this folder, with [uv](https://docs.astral.sh/uv/):

```sh
uv run --locked spike.py
```

It writes three INVENTED documents to `out/`, reads each, prints the text and the time taken, and exits with an error if the text layer is not read exactly or a scan loses more than one of its four lines.

## Result

On 2026-12-22 in a cloud session on Linux x64 (an Intel Xeon at 2.30 GHz), with uv 0.11.32, CPython 3.14.6, and tesserocr 2.13.0 reporting Tesseract 5.5.4:

| Document | Read by | Time | Lines read exactly |
|---|---|---|---|
| `letter.pdf`, a text layer | pypdf | 3 to 14 ms | 4 of 4 |
| `scan.png`, a page rotated 0.7 degrees | tesserocr | 161 ms | 3 of 4 |
| `scan.pdf`, the same page as an image-only PDF | pypdf's page images, then tesserocr | 138 to 140 ms | 3 of 4 |

On both scans, OCR read "Not a real patient" as "Nota real patient". It read the dose, the dates and the allergy exactly. pypdf's `page.images` gave the image of the image-only PDF with no further library, so no renderer such as pypdfium2 is needed for a scan saved as PDF. A PDF whose page is drawn as vectors with no text layer would need one; none is expected from a scanner.

On macOS arm64, **confirmed** in CI's `spikes` job on `macos-26`, run 340 on 2026-12-22, with uv 0.14.0 and Tesseract 5.5.4 inside tesserocr 2.13.0: the text PDF read 4 of 4 lines exactly in 12 ms; the PNG scan and the image-only PDF each read 3 of 4 lines exactly, in 241 and 243 ms. The line missed is the same as on Linux, "Not a" read as "Nota"; the dose, the dates and the allergy were exact. Earlier, run 332 was cancelled before a runner took it, with no step run.
