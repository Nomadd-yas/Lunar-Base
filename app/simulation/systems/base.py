from abc import ABC, abstractmethod

from app.models.station import StationState


class BaseSystem(ABC):
    @abstractmethod
    def update(self, state: StationState, dt: float) -> None:
        """Обновить состояние «на месте» для данной системы. dt — в симуляционных секундах."""
        ...
