from typing import Literal

from pydantic import BaseModel


class RoverState(BaseModel):
    position: tuple[float, float] = (-222.0, -40.0)  # припаркован у шлюзовой камеры (airlock)
    state: Literal["docked", "moving", "returning"] = "docked"
    battery: float = 100.0
    target: tuple[float, float] | None = None
    dust_trail_active: bool = False


class RoverCommand(BaseModel):
    action: Literal["send_to_crater", "return_to_base"]
    target: tuple[float, float] | None = None
