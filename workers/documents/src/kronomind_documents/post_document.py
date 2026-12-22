"""Posts a document version's text to `POST /n/<namespace>/documents` (ADR 0043, 4)."""

import dataclasses
import json
import urllib.error
import urllib.parse
import urllib.request


@dataclasses.dataclass(frozen=True)
class Answer:
    """The API's status and its JSON body."""

    status: int
    body: object


def post_document(*, api_url: str, token: str, namespace: str, document: dict[str, str]) -> Answer:
    """Sends the document with the token as a bearer header, its one place, and returns the answer,
    whatever its status. A connection that fails raises OSError."""
    url = f"{api_url.rstrip('/')}/n/{urllib.parse.quote(namespace, safe='')}/documents"
    request = urllib.request.Request(  # noqa: S310 (cli.run lets only http and https through)
        url,
        data=json.dumps(document).encode(),
        method="POST",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=300) as response:  # noqa: S310
            return Answer(status=response.status, body=json.loads(response.read() or b"null"))
    except urllib.error.HTTPError as error:
        with error:
            raw = error.read()
        try:
            body = json.loads(raw)
        except ValueError:
            body = raw.decode(errors="replace")
        return Answer(status=error.code, body=body)
