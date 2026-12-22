"""The English OCR data, downloaded once and checked against a pinned hash (ADR 0044, 2)."""

import hashlib
import pathlib
import urllib.request

# tessdata_fast, Apache-2.0, read on 2026-12-22, as in spikes/documents. A changed file is refused.
ENGLISH_URL = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata"
ENGLISH_SHA256 = "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2"


class OcrDataError(Exception):
    """The OCR data could not be fetched, or is not the file that was pinned."""


def choose_ocr_data_directory(home: pathlib.Path) -> pathlib.Path:
    """Chooses where the worker keeps the OCR data: beside the embedding model, under ~/.kronomind."""
    return home / ".kronomind" / "tessdata"


def ensure_ocr_data(directory: pathlib.Path) -> pathlib.Path:
    """Downloads eng.traineddata into the directory if it is not there, checks its hash, and
    returns the directory, for tesserocr."""
    target = directory / "eng.traineddata"
    if not target.exists():
        directory.mkdir(parents=True, exist_ok=True)
        try:
            # A fixed https address, not one a caller gives.
            with urllib.request.urlopen(ENGLISH_URL, timeout=60) as response:  # noqa: S310
                data = response.read()
        except OSError as error:
            raise OcrDataError(f"The English OCR data could not be downloaded: {error}") from error
        target.write_bytes(data)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    if digest != ENGLISH_SHA256:
        raise OcrDataError(
            f"{target} has the hash {digest}, not the pinned {ENGLISH_SHA256}. Delete it to fetch it again."
        )
    return directory
