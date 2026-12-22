import http.server
import io
import json
import pathlib
import tempfile
import threading
import unittest

from kronomind_documents.cli import run
from tests.fixtures import LINES, write_fixtures

# Not a token: a placeholder, joined so that the secret scan of the repository does not match it.
TOKEN = "".join(["kmt", "_", "T" * 43])


class FakeApi:
    """An HTTP server on a free local port that records each request and gives one scripted answer."""

    def __init__(self, status: int, answer: dict) -> None:
        self.requests: list[dict] = []
        fake = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                length = int(self.headers["Content-Length"])
                fake.requests.append(
                    {
                        "path": self.path,
                        "headers": dict(self.headers),
                        "body": json.loads(self.rfile.read(length)),
                    }
                )
                encoded = json.dumps(answer).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)

            def log_message(self, format: str, *args: object) -> None:
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class CliTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.directory = tempfile.TemporaryDirectory()
        cls.paths = write_fixtures(pathlib.Path(cls.directory.name))

    @classmethod
    def tearDownClass(cls) -> None:
        cls.directory.cleanup()

    def start_api(self, status: int = 201, answer: dict | None = None) -> FakeApi:
        api = FakeApi(status, answer if answer is not None else {"facts": [], "skipped": []})
        self.addCleanup(api.close)
        return api

    def run_worker(self, file: str, environ: dict[str, str]) -> tuple[int, str, str]:
        stdout, stderr = io.StringIO(), io.StringIO()
        arguments = [
            file,
            "--namespace",
            "clinic:invented",
            "--locator",
            "invented/letter-a",
            "--version",
            "2",
        ]
        code = run(arguments, environ, stdout, stderr)
        return code, stdout.getvalue(), stderr.getvalue()

    def environ(self, api: FakeApi) -> dict[str, str]:
        return {"KRONOMIND_API_URL": api.url, "KRONOMIND_API_TOKEN": TOKEN, "HOME": str(pathlib.Path.home())}

    def test_posts_a_text_pdf_as_a_document_with_its_text_exactly_and_prints_the_answer(self) -> None:
        api = self.start_api(answer={"facts": [{"fact_id": "f-1"}], "skipped": []})

        code, stdout, _ = self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))

        self.assertEqual(code, 0)
        self.assertEqual(json.loads(stdout), {"facts": [{"fact_id": "f-1"}], "skipped": []})
        self.assertEqual(
            [(request["path"], request["body"]) for request in api.requests],
            [
                (
                    "/n/clinic%3Ainvented/documents",
                    {
                        "text": "\n".join(LINES),
                        "locator": "invented/letter-a",
                        "version": "2",
                        "kind": "document",
                    },
                )
            ],
        )

    def test_posts_a_scan_as_a_scanned_document(self) -> None:
        api = self.start_api()

        self.run_worker(str(self.paths["scan.png"]), self.environ(api))

        self.assertEqual([request["body"]["kind"] for request in api.requests], ["scanned_document"])

    def test_exits_before_any_request_when_the_token_the_address_or_the_file_is_missing(self) -> None:
        api = self.start_api()
        full = self.environ(api)
        without_token = {key: value for key, value in full.items() if key != "KRONOMIND_API_TOKEN"}
        without_url = {key: value for key, value in full.items() if key != "KRONOMIND_API_URL"}

        codes = [
            self.run_worker(str(self.paths["letter.pdf"]), without_token)[0],
            self.run_worker(str(self.paths["letter.pdf"]), without_url)[0],
            self.run_worker(str(pathlib.Path(self.directory.name) / "missing.pdf"), full)[0],
        ]

        self.assertEqual([code != 0 for code in codes], [True, True, True])
        self.assertEqual(api.requests, [])

    def test_refuses_an_address_that_is_not_http_or_https_before_any_request(self) -> None:
        api = self.start_api()

        code, _, stderr = self.run_worker(
            str(self.paths["letter.pdf"]), {**self.environ(api), "KRONOMIND_API_URL": "file:///etc"}
        )

        self.assertEqual((code, api.requests), (2, []))
        self.assertIn("http or https", stderr)

    def test_sends_the_token_only_as_a_bearer_header_and_never_prints_it(self) -> None:
        api = self.start_api(status=403, answer={"error": {"code": "forbidden", "message": "Not for you."}})

        code, stdout, stderr = self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))
        request = api.requests[0]

        self.assertEqual(request["headers"]["Authorization"], f"Bearer {TOKEN}")
        self.assertNotIn(TOKEN, json.dumps(request["body"]) + request["path"] + stdout + stderr)
        self.assertNotEqual(code, 0)

    def test_exits_non_zero_with_the_error_code_and_message_of_an_answer_that_is_not_2xx(self) -> None:
        api = self.start_api(status=400, answer={"error": {"code": "invalid_input", "message": "Too long."}})

        code, _, stderr = self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))

        self.assertEqual(code, 1)
        self.assertIn("400 invalid_input: Too long.", stderr)
