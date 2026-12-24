"""Production HTTP safeguards applied before FastAPI parses uploads or JSON."""
from fastapi import HTTPException
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send


class ProductionHTTP:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def protected_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["Cache-Control"] = "no-store"
                headers["Referrer-Policy"] = "no-referrer"
                headers["X-Content-Type-Options"] = "nosniff"
                headers["Strict-Transport-Security"] = "max-age=31536000"
                headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
            await send(message)

        # Allow multipart overhead on top of the résumé's own 5 MiB file limit.
        upload = scope["path"].rstrip("/") in ("/resumes/upload", "/resumes/extract")
        limit = (6 if upload else 1) * 1024 * 1024
        length = Headers(scope=scope).get("content-length", "0")
        detail = "Request body is too large."
        if not length.isdecimal() or len(length) > 12 or int(length) > limit:
            return await JSONResponse({"detail": detail}, 413)(scope, receive, protected_send)

        received = 0

        async def bounded_receive():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(413, detail)
            return message

        await self.app(scope, bounded_receive, protected_send)


async def private_validation_error(request, exc):
    # Pydantic may include raw passwords, reset tokens or a full résumé in errors.
    return JSONResponse({"detail": "Check the required fields and their format."}, 422)
