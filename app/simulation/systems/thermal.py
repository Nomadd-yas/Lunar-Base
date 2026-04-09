from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class ThermalSystem(BaseSystem):
    def update(self, state: StationState, dt: float) -> None:
        eclss = state.eclss

        # ── Наружная температура зависит от дня/ночи ──────────────────────
        target_outside = (
            C.NIGHT_TEMP_OUTSIDE
            + (C.DAY_TEMP_OUTSIDE - C.NIGHT_TEMP_OUTSIDE) * eclss.solar_factor
        )
        eclss.temp_outside_c += (target_outside - eclss.temp_outside_c) * 0.05 * dt

        # ── Внутренняя температура ────────────────────────────────────────
        if state.shelter_mode:
            eclss.temp_inside_c = min(
                C.MAX_SHELTER_TEMP,
                eclss.temp_inside_c + C.SHELTER_TEMP_RISE * dt,
            )
        else:
            # Температура растёт при низком уровне энергии (слабее охлаждение)
            target = C.BASE_TEMP_INSIDE + (1.0 - eclss.energy_level / 100.0) * C.TEMP_ENERGY_FACTOR
            # Плавное приближение к целевой температуре
            eclss.temp_inside_c += (target - eclss.temp_inside_c) * 0.1 * dt
