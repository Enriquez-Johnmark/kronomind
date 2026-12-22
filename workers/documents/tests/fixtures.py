"""Writes the INVENTED documents the tests read: a PDF with a text layer, a scanned page as PNG, and
the same scan as an image-only PDF. Nothing in them is about a real patient."""

import io
import pathlib
import tempfile
import unittest

from PIL import Image, ImageDraw, ImageFont

LINES = [
    "INVENTED DATA. Not a real patient.",
    "Discharge letter for Invented Patient A, 2026-05-02.",
    "Metformin 500 mg twice daily was stopped on 2026-05-01.",
    "Allergy to penicillin: entered in error.",
]


def build_text_pdf(lines: list[str]) -> bytes:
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


def draw_scanned_page(lines: list[str]) -> Image.Image:
    """A grey page with the lines drawn on it, slightly rotated, as a scanner would give it."""
    page = Image.new("L", (1700, 700), 235)
    draw = ImageDraw.Draw(page)
    font = ImageFont.load_default(size=40)
    for index, line in enumerate(lines):
        draw.text((80, 80 + index * 70), line, fill=30, font=font)
    return page.rotate(0.7, fillcolor=235)


def write_fixtures(directory: pathlib.Path) -> dict[str, pathlib.Path]:
    """Writes the three invented documents into the directory and returns their paths by name."""
    paths = {name: directory / name for name in ("letter.pdf", "scan.png", "scan.pdf")}
    paths["letter.pdf"].write_bytes(build_text_pdf(LINES))
    scan = draw_scanned_page(LINES)
    scan.save(paths["scan.png"])
    scan.save(paths["scan.pdf"])
    return paths


def count_exact_lines(text: str) -> int:
    """How many of the invented lines appear in the text exactly."""
    return sum(line in text for line in LINES)


class FixtureTestCase(unittest.TestCase):
    """A test case with the invented documents written once into a temporary directory."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.directory = tempfile.TemporaryDirectory()
        cls.paths = write_fixtures(pathlib.Path(cls.directory.name))

    @classmethod
    def tearDownClass(cls) -> None:
        cls.directory.cleanup()
