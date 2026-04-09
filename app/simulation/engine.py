import asyncio
from collections import deque

from app.models.station import StationState
from app.models.events import ActionEvent
from app.simulation.cascade import CascadeEngine
from app.simulation.scenarios import load_scenario
from app.config import TICK_RATE, TIME_SCALE


class SimulationEngine:
    def __init__(self, connection_manager):
        self.state = StationState.create_initial()
        self.cascade = CascadeEngine()
        self.connection_manager = connection_manager
        self.tick_rate = TICK_RATE
        self.time_scale = TIME_SCALE
        self.running = False
        self.event_queue: deque[ActionEvent] = deque()

    async def start(self):
        self.running = True
        while self.running:
            self._process_events()
            dt = self.time_scale / self.tick_rate
            self.cascade.update(self.state, dt)
            if self.connection_manager.active_connections:
                await self._broadcast_state()
            await asyncio.sleep(1.0 / self.tick_rate)

    def inject_event(self, event: ActionEvent):
        self.event_queue.append(event)

    ALLOWED_SCALES = (0, 1, 10, 100, 1000)

    def set_time_scale(self, scale: float):
        if scale in self.ALLOWED_SCALES:
            self.time_scale = scale

    def apply_scenario(self, name: str):
        self.state = load_scenario(name)
        self.event_queue.clear()

    def reset(self):
        self.state = StationState.create_initial()
        self.event_queue.clear()

    def _process_events(self):
        while self.event_queue:
            event = self.event_queue.popleft()
            self.cascade.apply_event(self.state, event)

    async def _broadcast_state(self):
        data = self.state.model_dump()
        data["time_scale"] = self.time_scale
        await self.connection_manager.broadcast(data)
