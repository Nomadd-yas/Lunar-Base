from fastapi import APIRouter

from app.models.events import ActionEvent

router = APIRouter(prefix="/api")


def _get_rooms():
    from main import rooms
    return rooms


@router.get("/state/{room_id}")
async def get_state(room_id: str):
    room = _get_rooms().get_or_create(room_id)
    return room.engine.state


@router.post("/action/{room_id}")
async def perform_action(room_id: str, event: ActionEvent):
    room = _get_rooms().get_or_create(room_id)
    room.engine.inject_event(event)
    return {"status": "ok", "event": event.event_type}


@router.post("/reset/{room_id}")
async def reset_simulation(room_id: str):
    room = _get_rooms().get_or_create(room_id)
    room.engine.reset()
    return {"status": "ok"}


@router.get("/rooms")
async def list_rooms():
    rm = _get_rooms()
    return {
        "count": rm.room_count,
        "rooms": [
            {"id": rid, "clients": len(r.manager.active_connections)}
            for rid, r in rm._rooms.items()
        ],
    }
