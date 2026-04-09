from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class EnergySystem(BaseSystem):
    def update(self, state: StationState, dt: float) -> None:
        eclss = state.eclss

        # ── Цикл день/ночь ───────────────────────────────────────────────
        state.day_phase = (state.day_phase + dt / C.LUNAR_DAY_S) % 1.0

        # solar_factor: 1.0 днём (phase 0..0.5), 0.0 ночью (phase 0.5..1.0)
        # Плавный переход на границах через SOLAR_TRANSITION_FRAC
        phase = state.day_phase
        tr = C.SOLAR_TRANSITION_FRAC  # ширина перехода (доля периода)
        if phase < tr:
            # Рассвет (0 → tr): восход
            solar_factor = phase / tr
        elif phase < 0.5 - tr:
            # Полный день
            solar_factor = 1.0
        elif phase < 0.5 + tr:
            # Закат (0.5-tr → 0.5+tr)
            solar_factor = 1.0 - (phase - (0.5 - tr)) / (2.0 * tr)
        elif phase < 1.0 - tr:
            # Полная ночь
            solar_factor = 0.0
        else:
            # Предрассветный рассвет (1.0-tr → 1.0)
            solar_factor = (phase - (1.0 - tr)) / tr

        eclss.solar_factor = round(max(0.0, min(1.0, solar_factor)), 4)

        # ── Эффективность панелей зависит от запылённости ─────────────────
        eclss.panel_efficiency = max(0.05, 1.0 - state.dust.contamination * C.DUST_PANEL_IMPACT)

        # ── Выработка солнечной энергии (с учётом дня/ночи) ───────────────
        eclss.energy_kw = round(C.BASE_SOLAR_OUTPUT * eclss.panel_efficiency * eclss.solar_factor, 2)

        # Потребление
        consumption = C.BASE_CONSUMPTION
        if state.shelter_mode:
            consumption += C.SHELTER_EXTRA_CONSUMPTION
        if state.ship.fueling_active:
            consumption += C.SHIP_FUELING_CONSUMPTION

        # Баланс аккумулятора
        delta = (eclss.energy_kw - consumption) * dt / C.BATTERY_CAPACITY * 100.0
        eclss.energy_level = max(0.0, min(100.0, eclss.energy_level + delta))
