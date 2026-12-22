import hashlib
import pathlib
import tempfile
import unittest

from kronomind_documents.ocr_data import OcrDataError, choose_ocr_data_directory, ensure_ocr_data
from kronomind_documents.read_document import read_document
from tests.fixtures import LINES, FixtureTestCase, count_exact_lines


def fetch_ocr_data() -> pathlib.Path:
    return ensure_ocr_data(choose_ocr_data_directory(pathlib.Path.home()))


def refuse_ocr_data() -> pathlib.Path:
    raise AssertionError("A text layer needs no OCR data.")


class ReadDocumentTest(FixtureTestCase):
    def test_reads_a_text_pdf_exactly_as_a_document(self) -> None:
        read = read_document(self.paths["letter.pdf"], fetch_ocr_data)

        self.assertEqual((read.kind, read.text), ("document", "\n".join(LINES)))

    def test_reads_a_text_pdf_without_fetching_the_ocr_data(self) -> None:
        read = read_document(self.paths["letter.pdf"], refuse_ocr_data)

        self.assertEqual(read.kind, "document")

    def test_reads_a_scan_by_ocr_as_a_scanned_document(self) -> None:
        read = read_document(self.paths["scan.png"], fetch_ocr_data)

        self.assertEqual(read.kind, "scanned_document")
        # The spike read three of four lines exactly; OCR is not exact.
        self.assertGreaterEqual(count_exact_lines(read.text), len(LINES) - 1)

    def test_reads_an_image_only_pdf_by_ocr_as_a_scanned_document(self) -> None:
        read = read_document(self.paths["scan.pdf"], fetch_ocr_data)

        self.assertEqual(read.kind, "scanned_document")
        self.assertGreaterEqual(count_exact_lines(read.text), len(LINES) - 1)


class OcrDataTest(unittest.TestCase):
    def test_refuses_ocr_data_whose_hash_is_not_the_pinned_one(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            (pathlib.Path(directory) / "eng.traineddata").write_bytes(b"not the English data")

            with self.assertRaises(OcrDataError) as raised:
                ensure_ocr_data(pathlib.Path(directory))

        self.assertIn(hashlib.sha256(b"not the English data").hexdigest(), str(raised.exception))
