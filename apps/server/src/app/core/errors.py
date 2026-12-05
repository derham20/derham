"""FR-UI-06: every error is {"error": {"message", "code", "extra_details"?}}."""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException


class AppError(Exception):
    def __init__(self, status: int, message: str, extra_details: dict[str, Any] | None = None):
        self.status = status
        self.message = message
        self.extra_details = extra_details


def error_response(status: int, message: str, extra_details: dict[str, Any] | None = None) -> JSONResponse:
    body: dict[str, Any] = {"message": message, "code": status}
    if extra_details is not None:
        body["extra_details"] = extra_details
    return JSONResponse(status_code=status, content={"error": body})


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError) -> JSONResponse:
        response = error_response(exc.status, exc.message, exc.extra_details)
        if (wait := getattr(exc, "retry_after", None)) is not None:  # rate limits (core/ratelimit.py)
            response.headers["Retry-After"] = str(wait)
        return response

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException) -> JSONResponse:
        return error_response(exc.status_code, str(exc.detail))

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        parts = []
        for err in exc.errors():
            field = ".".join(str(p) for p in err["loc"][1:])
            parts.append(f"{field}: {err['msg']}" if field else err["msg"])
        return error_response(422, "; ".join(parts) or "Invalid request")

    @app.exception_handler(IntegrityError)
    async def integrity_error(_: Request, __: IntegrityError) -> JSONResponse:
        # Runs after get_conn has rolled back, so the transaction is already clean.
        return error_response(409, "Conflict")
