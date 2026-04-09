"""Менеджер комнат — изолированная симуляция для каждого пользователя/сессии."""

import asyncio
import time
from app.simulation.engine import SimulationEngine
from app.services.connection_manager import ConnectionManager


# Комната без подключений удаляется через ROOM_TTL секунд
ROOM_TTL = 300  # 5 минут


class Room:
    __slots__ = ('room_id', 'manager', 'engine', 'task', 'last_active')

    def __init__(self, room_id: str):
        self.room_id = room_id
        self.manager = ConnectionManager()
        self.engine = SimulationEngine(self.manager)
        self.task: asyncio.Task | None = None
        self.last_active = time.monotonic()

    def start(self):
        if self.task is None or self.task.done():
            self.task = asyncio.create_task(self.engine.start())

    async def stop(self):
        if self.task and not self.task.done():
            self.engine.running = False
            self.task.cancel()
            try:
                await self.task
            except asyncio.CancelledError:
                pass

    def touch(self):
        self.last_active = time.monotonic()

    @property
    def is_empty(self):
        return len(self.manager.active_connections) == 0

    @property
    def is_expired(self):
        return self.is_empty and (time.monotonic() - self.last_active) > ROOM_TTL


class RoomManager:
    def __init__(self):
        self._rooms: dict[str, Room] = {}
        self._cleanup_task: asyncio.Task | None = None

    def get_or_create(self, room_id: str) -> Room:
        if room_id not in self._rooms:
            room = Room(room_id)
            room.start()
            self._rooms[room_id] = room
        room = self._rooms[room_id]
        room.touch()
        return room

    async def remove(self, room_id: str):
        room = self._rooms.pop(room_id, None)
        if room:
            await room.stop()

    def start_cleanup_loop(self):
        """Запускает фоновую задачу для удаления пустых комнат."""
        if self._cleanup_task is None or self._cleanup_task.done():
            self._cleanup_task = asyncio.create_task(self._cleanup_loop())

    async def _cleanup_loop(self):
        while True:
            await asyncio.sleep(60)
            expired = [rid for rid, r in self._rooms.items() if r.is_expired]
            for rid in expired:
                await self.remove(rid)

    async def shutdown(self):
        if self._cleanup_task:
            self._cleanup_task.cancel()
        for room in list(self._rooms.values()):
            await room.stop()
        self._rooms.clear()

    @property
    def room_count(self):
        return len(self._rooms)
