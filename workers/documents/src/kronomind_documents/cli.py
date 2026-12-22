"""The `kronomind-documents` command: read one file, post its text, print the answer."""

import argparse
import json
import os
import pathlib
import sys
import urllib.parse
from collections.abc import Mapping
from typing import TextIO

from kronomind_documents.ocr_data import OcrDataError, default_ocr_data_directory, ensure_ocr_data
from kronomind_documents.post_document import post_document
from kronomind_documents.read_document import read_document

USAGE_ERROR = 2


def run(arguments: list[str], environ: Mapping[str, str], stdout: TextIO, stderr: TextIO) -> int:
    """Runs the command and returns its exit code: 0 for a 2xx answer, 1 for any other answer or a
    failed read or connection, 2 for a usage error, found before any request. The address and the
    token come from the environment only (ADR 0044, 6), and the token is never printed."""
    parser = argparse.ArgumentParser(
        prog="kronomind-documents",
        description="Reads a PDF file or a scan and posts its text to Kronomind. Invented data only.",
    )
    parser.add_argument("file", type=pathlib.Path)
    parser.add_argument("--namespace", required=True)
    parser.add_argument("--locator", required=True, help="Names the document, the same for every version.")
    parser.add_argument("--version", required=True, help="Names this version of the document.")
    parser.add_argument(
        "--access-label", help="One of the caller's own access labels; left out, the source is open."
    )
    options = parser.parse_args(arguments)

    api_url = environ.get("KRONOMIND_API_URL", "")
    token = environ.get("KRONOMIND_API_TOKEN", "")
    missing = [
        name for name, value in (("KRONOMIND_API_URL", api_url), ("KRONOMIND_API_TOKEN", token)) if not value
    ]
    if missing:
        print(f"kronomind-documents: set {' and '.join(missing)}.", file=stderr)
        return USAGE_ERROR
    # urllib would also open file:// and ftp:// addresses; only the API's own schemes are sent to.
    if urllib.parse.urlparse(api_url).scheme not in ("http", "https"):
        print("kronomind-documents: KRONOMIND_API_URL must be an http or https address.", file=stderr)
        return USAGE_ERROR
    if not options.file.is_file():
        print(f"kronomind-documents: no file {options.file}.", file=stderr)
        return USAGE_ERROR

    try:
        ocr_data = ensure_ocr_data(
            default_ocr_data_directory(pathlib.Path(environ.get("HOME", pathlib.Path.home())))
        )
        read = read_document(options.file, ocr_data)
    except (OcrDataError, OSError, ValueError) as error:
        print(f"kronomind-documents: {options.file} could not be read: {error}", file=stderr)
        return 1
    document = {"text": read.text, "locator": options.locator, "version": options.version, "kind": read.kind}
    if options.access_label is not None:
        document["access_label"] = options.access_label

    try:
        answer = post_document(api_url=api_url, token=token, namespace=options.namespace, document=document)
    except OSError as error:
        print(f"kronomind-documents: the API at {api_url} could not be reached: {error}", file=stderr)
        return 1
    if 200 <= answer.status < 300:
        print(json.dumps(answer.body, indent=2), file=stdout)
        return 0
    print(f"kronomind-documents: the API answered {_describe_error(answer.status, answer.body)}", file=stderr)
    return 1


def _describe_error(status: int, body: object) -> str:
    if isinstance(body, dict) and isinstance(error := body.get("error"), dict):
        return f"{status} {error.get('code')}: {error.get('message')}"
    return f"{status}: {body}"


def main() -> None:
    """The entry point of `uv run kronomind-documents`."""
    sys.exit(run(sys.argv[1:], os.environ, sys.stdout, sys.stderr))
