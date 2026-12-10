"""Private server-to-server client for Obuna Plus."""
import json
from urllib.error import HTTPError
from urllib.request import Request, urlopen


class BridgeError(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


class Bridge:
    def __init__(self, url, key, access=""):
        self.url = url.rstrip("/") + "/api/bridge/"
        self.headers = {"Content-Type": "application/json", "Authorization": "Bearer " + key}
        if access:
            self.headers["OAI-Sites-Authorization"] = "Bearer " + access

    def __call__(self, action, **data):
        req = Request(self.url + action, json.dumps(data).encode(), self.headers)
        try:
            with urlopen(req, timeout=5) as result:
                return json.load(result)
        except HTTPError as exc:
            try:
                message = json.load(exc).get("error", "Do‘kon bilan aloqa xatosi.")
            except (ValueError, AttributeError):
                message = "Do‘kon bilan aloqa xatosi."
            raise BridgeError(exc.code, message) from None
