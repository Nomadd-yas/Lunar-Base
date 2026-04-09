from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class AtmosphereSystem(BaseSystem):
    def update(self, state: StationState, dt: float) -> None:
        eclss = state.eclss

        # Регенерация O2 зависит от уровня энергии И наличия воды (электролиз)
        energy_factor = eclss.energy_level / 100.0
        water_factor = min(1.0, eclss.h2o_liters / C.H2O_CRITICAL_LEVEL)
        o2_regen = C.BASE_O2_REGEN * energy_factor * water_factor
        o2_delta = (o2_regen - C.BASE_O2_CONSUMPTION) * dt

        eclss.o2_level = max(0.0, min(100.0, eclss.o2_level + o2_delta))
        eclss.o2_days = round(eclss.o2_level * C.O2_DAYS_PER_PERCENT, 1)
        # CO2 растёт по мере падения O2: 0.04% в норме, до ~2% при критическом истощении O2
        eclss.co2_level = round(0.04 + max(0.0, (95.0 - eclss.o2_level)) * 0.02, 3)
