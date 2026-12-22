# kronomind-documents

A command that reads one PDF file or scan and posts its text to Kronomind's HTTP API, as one version of a document ([ADR 0044](../../docs/architecture/adr/0044-a-python-worker-reads-documents-and-posts-their-text.md), [ADR 0043](../../docs/architecture/adr/0043-a-document-version-is-one-source-remembered-over-the-api.md)). It is a caller of the API like any other. It never opens the database and holds no rule about facts.

> **Invented data only.** Kronomind is not ready for real patient data. See [`apps/api`](../../apps/api/README.md).

## Run it

Python 3.14 and [uv](https://docs.astral.sh/uv/). From this folder:

```sh
KRONOMIND_API_URL=http://127.0.0.1:8787 KRONOMIND_API_TOKEN=<token> uv run --locked kronomind-documents letter.pdf --namespace patients:invented --locator invented-hospital/discharge/a --version 2
```

It prints the API's answer, the facts recorded and the facts skipped, and exits 0. Any other answer exits 1 with its code and message. A missing variable or file, or an address that is not http or https, exits 2 before any request.

| Input | Meaning |
|---|---|
| `KRONOMIND_API_URL` | The API's address. Read from the environment only |
| `KRONOMIND_API_TOKEN` | The caller's token, sent only as `Authorization: Bearer`, never printed. Read from the environment only, so that it stays out of the shell history and the process list |
| `<file>` | A PDF file, or an image: `.png`, `.jpg`, `.jpeg`, `.tif`, `.tiff` |
| `--namespace` | The namespace the token belongs to |
| `--locator` | Names the document, the same for every version |
| `--version` | Names this version |
| `--access-label` | Optional: one of the caller's own access labels |

A PDF page with a text layer is read by pypdf. A page with no text layer, and an image file, are read by OCR with tesserocr, whose wheel includes Tesseract. When any text came from OCR, the kind is `scanned_document`; otherwise it is `document`. OCR is not exact: in the spike it read three of four lines of a clean invented page exactly.

The first OCR downloads the English data, `eng.traineddata` from tessdata_fast (Apache-2.0), into `~/.kronomind/tessdata`. A file whose SHA-256 differs from the pinned one is refused.

## Check it

```sh
uv run --locked python -m unittest
```

```sh
uv run --locked ruff format --check
```

```sh
uv run --locked ruff check
```

The tests write invented documents with [`tests/fixtures.py`](tests/fixtures.py), and post them to a fake API on a local port.

| Dependency | Version | Why |
|---|---|---|
| pypdf | 7.4.2 | Reads a PDF's text layer and its images. BSD-3-Clause, pure Python |
| tesserocr | 2.13.0 | OCR, with Tesseract 5.5.4 and Leptonica in its wheel. MIT |
| pillow | 13.0.0 | Opens images for OCR |
| ruff | 0.17.6 | Format and lint, in development only |
