from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class WaterSystem(BaseSystem):
    def update(self, state: StationState, dt: float) -> None:
        eclss = state.eclss

        # Потребление экипажем (пить, гигиена)
        crew_consumption = C.BASE_H2O_CONSUMPTION * dt

        # Электролиз: вода → O₂ (пропорционально доступной энергии)
        energy_factor = eclss.energy_level / 100.0
        electrolysis = C.H2O_ELECTROLYSIS_RATE * energy_factor * dt

        eclss.h2o_liters = max(0.0, eclss.h2o_liters - crew_consumption - electrolysis)
        eclss.h2o_days = round(eclss.h2o_liters * C.H2O_DAYS_PER_LITER, 1)
