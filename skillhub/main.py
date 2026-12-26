from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import accounts, settings, skills
from .db import DB, initialize


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize()
    yield


app = FastAPI(title="SkillHub", lifespan=lifespan, docs_url=None, redoc_url=None)
for router in (accounts.router, skills.router, settings.router):
    app.include_router(router, prefix="/api/v1")


@app.exception_handler(RequestValidationError)
async def invalid_input(request: Request, exc: RequestValidationError):
    # Validation errors can contain the submitted password.
    return JSONResponse(
        {"detail": "输入格式有误，请检查邮箱、密码长度和其他必填项"}, status_code=422
    )


@app.middleware("http")
async def protect_writes(request: Request, call_next):
    # Cross-origin forms cannot set this header. The API does not grant CORS access.
    if (
        request.method not in ("GET", "HEAD", "OPTIONS")
        and request.headers.get("X-SkillHub") != "1"
    ):
        return JSONResponse({"detail": "缺少 X-SkillHub 请求头"}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = (
        "public, max-age=31536000, immutable"
        if request.url.path.startswith("/assets/") and response.status_code == 200
        else "no-store"
    )
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'"
    )
    return response


@app.get("/healthz")
def health(db: DB):
    db.execute("SELECT 1 FROM users LIMIT 1")
    return {"status": "ok"}


@app.get("/console")
@app.get("/console/")
def console():
    return RedirectResponse("/console/skills")


web = Path(__file__).resolve().parents[1] / "frontend" / "dist"
if web.is_dir():
    app.mount("/assets", StaticFiles(directory=web / "assets"))

    @app.get("/favicon.svg")
    def icon():
        return FileResponse(web / "favicon.svg")

    @app.get("/")
    @app.get("/login")
    @app.get("/register")
    @app.get("/hub")
    @app.get("/skills/{slug}")
    @app.get("/plugins/{slug}")
    @app.get("/console/{page}")
    def spa():
        return FileResponse(web / "index.html")
