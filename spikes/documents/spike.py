"""Throwaway spike for EPIC-19: can pypdf and tesserocr turn invented documents into text?

Generates three INVENTED documents (a PDF with a text layer, a scanned page as PNG, and the same
scan as an image-only PDF), then reads each: pypdf for a text layer, tesserocr for the images.
Run from this folder: `uv run spike.py`. Prints the text found and the time each read took.
"""

import hashlib
import io
import pathlib
import sys
import time
import urllib.request

import tesserocr
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader

HERE = pathlib.Path(__file__).parent
OUT = HERE / "out"
TESSDATA = HERE / "tessdata"
# tessdata_fast, Apache-2.0, read on 2026-12-22. Pinned by hash: a changed file fails the spike.
ENGLISH_URL = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata"
ENGLISH_SHA256 = "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2"
LINES = [
    "INVENTED DATA. Not a real patient.",
    "Discharge letter for Invented Patient A, 2026-05-02.",
    "Metformin 500 mg twice daily was stopped on 2026-05-01.",
    "Allergy to penicillin: entered in error.",
]


def text_pdf(lines: list[str]) -> bytes:
    """A one-page PDF whose text layer holds the lines, written by hand to need no library."""
    stream = "BT /F1 12 Tf 72 720 Td 16 TL " + " ".join(f"({line}) '" for line in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R"
        " /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{number} 0 obj\n{body}\nendobj\n".encode("latin-1"))
    table = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        out.write(f"{offset:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n".encode())
    return out.getvalue()


def scanned_page(lines: list[str]) -> Image.Image:
    """A grey page with the lines drawn on it, slightly rotated, as a scanner would give it."""
    page = Image.new("L", (1700, 700), 235)
    draw = ImageDraw.Draw(page)
    font = ImageFont.load_default(size=40)
    for index, line in enumerate(lines):
        draw.text((80, 80 + index * 70), line, fill=30, font=font)
    return page.rotate(0.7, fillcolor=235)


def fetch_english() -> None:
    """Downloads the English OCR data once, and refuses a file whose hash differs from the pin."""
    target = TESSDATA / "eng.traineddata"
    if not target.exists():
        TESSDATA.mkdir(exist_ok=True)
        with urllib.request.urlopen(ENGLISH_URL) as response:
            target.write_bytes(response.read())
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    if digest != ENGLISH_SHA256:
        sys.exit(f"eng.traineddata has hash {digest}, not the pinned one.")


def ocr(image: Image.Image) -> str:
    """The text tesserocr reads from one image, with the English data in this folder."""
    with tesserocr.PyTessBaseAPI(path=str(TESSDATA), lang="eng") as api:
        api.SetImage(image)
        return api.GetUTF8Text()


def read(path: pathlib.Path) -> str:
    """A text layer if the file has one, otherwise OCR of each page image."""
    if path.suffix == ".png":
        return ocr(Image.open(path))
    pages = []
    for page in PdfReader(path).pages:
        text = page.extract_text()
        if text.strip():
            pages.append(text)
        else:
            pages.extend(ocr(embedded.image) for embedded in page.images)
    return "\n".join(pages)


def main() -> None:
    fetch_english()
    OUT.mkdir(exist_ok=True)
    (OUT / "letter.pdf").write_bytes(text_pdf(LINES))
    scan = scanned_page(LINES)
    scan.save(OUT / "scan.png")
    scan.save(OUT / "scan.pdf")
    print("tesserocr", tesserocr.__version__, "tesseract", tesserocr.tesseract_version().splitlines()[0])
    # Fewest lines that must come back exactly: all of a text layer, most of a scan.
    least = {"letter.pdf": len(LINES), "scan.png": len(LINES) - 1, "scan.pdf": len(LINES) - 1}
    short = []
    for name in least:
        started = time.perf_counter()
        text = read(OUT / name)
        elapsed = (time.perf_counter() - started) * 1000
        found = sum(1 for line in LINES if line in text)
        print(f"--- {name}: {elapsed:.0f} ms, {found} of {len(LINES)} lines exact")
        print(text.strip())
        if found < least[name]:
            short.append(name)
    if short:
        sys.exit(f"Too few lines read exactly from {', '.join(short)}.")


if __name__ == "__main__":
    main()
