from contextlib import asynccontextmanager

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.services.room_manager import RoomManager
from app.api.routes import router
from app.api.websocket import router as ws_router

rooms = RoomManager()


@asynccontextmanager
async def lifespan(app: FastAPI):
    rooms.start_cleanup_loop()
    yield
    await rooms.shutdown()


app = FastAPI(title="Lunar Base Digital Twin", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
app.include_router(ws_router)


# Раздаём собранный фронтенд (production) — должно идти ПОСЛЕ маршрутов API/WS
# ВАЖНО: StaticFiles с html=True на "/" перехватывает ВСЁ включая WebSocket.
# Используем кастомный catch-all GET вместо mount, чтобы WS работал.
_frontend_dist = Path(__file__).parent / "frontend_game_lib_use" / "dist"
if _frontend_dist.exists():
    from starlette.responses import FileResponse
    from fastapi.staticfiles import StaticFiles

    # Отдаём статические ассеты (JS, CSS, модели) через /assets
    app.mount("/assets", StaticFiles(directory=_frontend_dist / "assets"), name="static-assets")
    app.mount("/models", StaticFiles(directory=_frontend_dist / "models"), name="static-models")

    @app.get("/{path:path}")
    async def serve_spa(path: str):
        """SPA fallback — отдаём index.html для всех неизвестных GET-путей."""
        file = _frontend_dist / path
        if file.is_file():
            return FileResponse(file)
        return FileResponse(_frontend_dist / "index.html")
else:
    @app.get("/")
    async def health():
        return {"status": "ok", "project": "lunar-base", "hint": "run: cd frontend_game_lib_use && npm run build"}
