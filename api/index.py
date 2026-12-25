"""Same-origin Vercel function serving the existing FastAPI routes."""
from urllib.parse import parse_qsl, urlencode

from backend.main import app


class ApiPrefix:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            path = scope["path"]
            params = parse_qsl(scope["query_string"].decode(), keep_blank_values=True)
            if path in ("/api", "/api/index", "/api/index.py"):
                path = "/api/" + dict(params).get("__route", "").lstrip("/")
            if path.startswith("/api/"):
                path = path[4:]
            query = urlencode([(k, v) for k, v in params if k != "__route"])
            scope = dict(scope, path=path, raw_path=path.encode(), query_string=query.encode())
        await self.app(scope, receive, send)


app.add_middleware(ApiPrefix)
