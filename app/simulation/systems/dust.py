from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class DustSystem(BaseSystem):
    def update(self, state: StationState, dt: float) -> None:
        dust = state.dust

        if state.rover.dust_trail_active:
            dust.contamination = min(1.0, dust.contamination + C.DUST_ACCUMULATION_RATE * dt)

        if dust.cleaning_active:
            dust.contamination = max(0.0, dust.contamination - C.DUST_CLEAN_RATE * dt)
            if dust.contamination <= 0.0:
                dust.cleaning_active = False
