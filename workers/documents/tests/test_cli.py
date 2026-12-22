import http.server
import io
import json
import pathlib
import threading

from kronomind_documents.cli import run
from tests.fixtures import LINES, FixtureTestCase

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


class CliTest(FixtureTestCase):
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

    def test_posts_a_text_pdf_as_a_document_with_its_text_exactly(self) -> None:
        api = self.start_api()

        self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))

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

    def test_prints_the_answer_of_the_api_and_exits_0(self) -> None:
        api = self.start_api(answer={"facts": [{"fact_id": "f-1"}], "skipped": []})

        code, stdout, _ = self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))

        self.assertEqual((code, json.loads(stdout)), (0, {"facts": [{"fact_id": "f-1"}], "skipped": []}))

    def test_posts_a_scan_as_a_scanned_document(self) -> None:
        api = self.start_api()

        self.run_worker(str(self.paths["scan.png"]), self.environ(api))

        self.assertEqual([request["body"]["kind"] for request in api.requests], ["scanned_document"])

    def test_exits_2_before_any_request_without_a_token(self) -> None:
        api = self.start_api()
        environ = {key: value for key, value in self.environ(api).items() if key != "KRONOMIND_API_TOKEN"}

        code, _, _ = self.run_worker(str(self.paths["letter.pdf"]), environ)

        self.assertEqual((code, api.requests), (2, []))

    def test_exits_2_before_any_request_without_an_address(self) -> None:
        api = self.start_api()
        environ = {key: value for key, value in self.environ(api).items() if key != "KRONOMIND_API_URL"}

        code, _, _ = self.run_worker(str(self.paths["letter.pdf"]), environ)

        self.assertEqual((code, api.requests), (2, []))

    def test_exits_2_before_any_request_for_a_file_that_does_not_exist(self) -> None:
        api = self.start_api()

        code, _, _ = self.run_worker(
            str(pathlib.Path(self.directory.name) / "missing.pdf"), self.environ(api)
        )

        self.assertEqual((code, api.requests), (2, []))

    def test_refuses_an_address_that_is_not_http_or_https_before_any_request(self) -> None:
        api = self.start_api()

        code, _, stderr = self.run_worker(
            str(self.paths["letter.pdf"]), {**self.environ(api), "KRONOMIND_API_URL": "file:///etc"}
        )

        self.assertEqual((code, api.requests), (2, []))
        self.assertIn("http or https", stderr)

    def test_sends_the_token_as_a_bearer_header(self) -> None:
        api = self.start_api()

        self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))

        self.assertEqual(api.requests[0]["headers"]["Authorization"], f"Bearer {TOKEN}")

    def test_never_prints_the_token_nor_sends_it_in_the_body_or_the_path(self) -> None:
        api = self.start_api(status=403, answer={"error": {"code": "forbidden", "message": "Not for you."}})

        _, stdout, stderr = self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))
        request = api.requests[0]

        self.assertNotIn(TOKEN, json.dumps(request["body"]) + request["path"] + stdout + stderr)

    def test_exits_1_with_the_error_code_and_message_of_an_answer_that_is_not_2xx(self) -> None:
        api = self.start_api(status=400, answer={"error": {"code": "invalid_input", "message": "Too long."}})

        code, _, stderr = self.run_worker(str(self.paths["letter.pdf"]), self.environ(api))

        self.assertEqual(code, 1)
        self.assertIn("400 invalid_input: Too long.", stderr)
