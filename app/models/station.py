from pydantic import BaseModel

from app.models.eclss import ECLSSState
from app.models.rover import RoverState
from app.models.environment import RadiationState, DustState, PressureState


class ModuleState(BaseModel):
    name: str
    type: str
    position: tuple[float, float, float] = (0.0, 0.0, 0.0)
    status: str = "nominal"


class ShipState(BaseModel):
    phase: str = "docked"          # docked | fueling | launching | orbit | landing (пришвартован | заправка | запуск | орбита | посадка)
    fueling_active: bool = False   # True во время заправки → повышенный расход энергии

class StationState(BaseModel):
    timestamp: float = 0.0
    day_phase: float = 0.15          # 0.0-1.0 позиция в лунном дне (0.15 = утро)
    eclss: ECLSSState = ECLSSState()
    rover: RoverState = RoverState()
    radiation: RadiationState = RadiationState()
    dust: DustState = DustState()
    pressure: PressureState = PressureState()
    shelter_mode: bool = False
    shelter_manual: bool = False      # ручное включение укрытия (не сбрасывается радиацией)
    ship: ShipState = ShipState()
    modules: dict[str, ModuleState] = {}

    @staticmethod
    def create_initial() -> "StationState":
        return StationState(
            # Позиции соответствуют границам GLB × BASE_SCALE (1 единица = 1159 м)
            modules={
                "habitat": ModuleState(
                    name="Habitation Module",
                    type="habitat",
                    position=(-0.013, 0.0, -0.048),
                ),
                "lab": ModuleState(
                    name="Laboratory",
                    type="lab",
                    position=(0.065, 0.0, 0.017),
                ),
                "energy": ModuleState(
                    name="Energy Module",
                    type="energy",
                    position=(-0.028, 0.0, 0.029),
                ),
                "airlock": ModuleState(
                    name="Airlock",
                    type="airlock",
                    position=(0.046, 0.0, -0.040),
                ),
                "storage": ModuleState(
                    name="Storage",
                    type="storage",
                    position=(0.010, 0.0, -0.004),
                ),
            }
        )
