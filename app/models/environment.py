from typing import Literal

from pydantic import BaseModel


class RadiationState(BaseModel):
    level_usv: float = 0.5
    zone: Literal["green", "yellow", "red"] = "green"
    solar_flare_active: bool = False
    flare_remaining_s: float = 0.0


class DustState(BaseModel):
    contamination: float = 0.0
    cleaning_active: bool = False


class PressureState(BaseModel):
    pressure_kpa: float = 101.3      # текущее внутреннее давление (кПа)
    integrity: float = 1.0           # 0.0 = полный пробой, 1.0 = норма
    breach_active: bool = False      # активная разгерметизация
    seal_active: bool = False        # идёт автоматическая герметизация
