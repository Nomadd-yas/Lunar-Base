import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.models.events import ActionEvent

router = APIRouter()
log = logging.getLogger("ws")


def _get_rooms():
    from main import rooms
    return rooms


@router.websocket("/ws/sim")
async def simulation_ws_default(websocket: WebSocket):
    """Fallback: без room_id создаём случайную комнату."""
    import uuid
    await simulation_ws_room(websocket, str(uuid.uuid4()))


@router.websocket("/ws/sim/{room_id}")
async def simulation_ws_room(websocket: WebSocket, room_id: str):
    room_mgr = _get_rooms()
    room = room_mgr.get_or_create(room_id)
    mgr = room.manager
    eng = room.engine

    await mgr.connect(websocket)
    room.touch()
    log.info("Room %s: client connected (%d total)", room_id, len(mgr.active_connections))
    try:
        while True:
            data = await websocket.receive_json()
            room.touch()
            try:
                evt = data.get("event_type")
                if evt == "set_time_scale":
                    scale = data.get("params", {}).get("scale", 10)
                    eng.set_time_scale(scale)
                    continue
                if evt == "load_scenario":
                    name = data.get("params", {}).get("name", "nominal")
                    eng.apply_scenario(name)
                    continue

                event = ActionEvent(**data)
                eng.inject_event(event)
            except Exception as e:
                log.warning("Room %s: invalid event %s: %s", room_id, data, e)
                await websocket.send_json({"error": str(e)})
    except WebSocketDisconnect:
        mgr.disconnect(websocket)
        room.touch()
        log.info("Room %s: client disconnected (%d remaining)", room_id, len(mgr.active_connections))
    except Exception as e:
        log.error("Room %s: WebSocket error: %s", room_id, e)
        mgr.disconnect(websocket)
