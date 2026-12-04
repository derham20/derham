from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError

from app.api.router import api_router
from app.core.config import settings

app = FastAPI(title="Derham API")

# Client sends cookies (credentials: "include"), so origins must be explicit, never "*".
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(IntegrityError)
async def integrity_error(_: Request, __: IntegrityError) -> JSONResponse:
    # Runs after get_conn has rolled back, so the transaction is already clean.
    return JSONResponse(status_code=409, content={"detail": "Conflict"})


app.include_router(api_router)
