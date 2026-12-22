"""Turns one file into text: a PDF's text layer with pypdf, or its images and a scan with tesserocr."""

import dataclasses
import pathlib
from collections.abc import Callable
from typing import Literal

import tesserocr
from PIL import Image
from pypdf import PdfReader

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".tif", ".tiff"}


@dataclasses.dataclass(frozen=True)
class DocumentText:
    """The text of a file, and how it was obtained: the source kind of ADR 0043, 2."""

    text: str
    kind: Literal["document", "scanned_document"]


def read_document(path: pathlib.Path, fetch_ocr_data: Callable[[], pathlib.Path]) -> DocumentText:
    """Reads a PDF page by page, by OCR of its images when a page has no text layer, or an image
    file by OCR. The kind is `scanned_document` when any text came from OCR. The OCR data is
    fetched only when a page needs OCR, so a text layer is read with no download."""
    if path.suffix.lower() in IMAGE_SUFFIXES:
        with Image.open(path) as image:
            return DocumentText(text=_ocr(image, fetch_ocr_data()).strip(), kind="scanned_document")
    pages: list[str] = []
    scanned = False
    for page in PdfReader(path).pages:
        text = page.extract_text()
        if text.strip():
            pages.append(text)
            continue
        scanned = True
        ocr_data = fetch_ocr_data()
        pages.extend(_ocr(embedded.image, ocr_data).strip() for embedded in page.images)
    return DocumentText(text="\n".join(pages), kind="scanned_document" if scanned else "document")


def _ocr(image: Image.Image, ocr_data: pathlib.Path) -> str:
    with tesserocr.PyTessBaseAPI(path=str(ocr_data), lang="eng") as api:
        api.SetImage(image)
        return api.GetUTF8Text()
