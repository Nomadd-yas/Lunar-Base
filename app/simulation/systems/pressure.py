from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class PressureSystem(BaseSystem):
    """Система давления / герметичности корпуса.

    При пробое (breach_active) давление падает. Автоматическая герметизация
    (seal_active) медленно восстанавливает integrity и останавливает утечку.

    Каскады:
      pressure < 80 кПа → ускоренная утечка O₂
      pressure < 50 кПа → внутренняя температура падает к внешней
    """

    def update(self, state: StationState, dt: float) -> None:
        p = state.pressure

        # ── Пробой: давление падает ──────────────────────────────────────
        if p.breach_active and p.integrity < 1.0:
            leak_rate = C.BREACH_RATE_DEFAULT * (1.0 - p.integrity)
            p.pressure_kpa = max(0.0, p.pressure_kpa - leak_rate * dt)

        # ── Автоматическая герметизация ──────────────────────────────────
        if p.seal_active:
            p.integrity = min(1.0, p.integrity + C.SEAL_REPAIR_RATE * dt)
            if p.integrity >= 0.95:
                p.breach_active = False
                p.seal_active = False

        # ── Реприссуризация при целом корпусе ────────────────────────────
        if not p.breach_active and p.pressure_kpa < C.NOMINAL_PRESSURE_KPA:
            p.pressure_kpa = min(
                C.NOMINAL_PRESSURE_KPA,
                p.pressure_kpa + C.PRESSURE_REPRESSURIZE_RATE * dt,
            )

        # ── Каскад: низкое давление → ускоренная утечка O₂ ──────────────
        if p.pressure_kpa < C.PRESSURE_O2_LEAK_THRESHOLD:
            leak_factor = 1.0 - p.pressure_kpa / C.PRESSURE_O2_LEAK_THRESHOLD
            state.eclss.o2_level = max(
                0.0, state.eclss.o2_level - 0.1 * leak_factor * dt
            )

        # ── Каскад: очень низкое давление → температура падает ───────────
        if p.pressure_kpa < C.PRESSURE_THERMAL_THRESHOLD:
            cold_factor = 1.0 - p.pressure_kpa / C.PRESSURE_THERMAL_THRESHOLD
            target_temp = (
                state.eclss.temp_inside_c
                + (state.eclss.temp_outside_c - state.eclss.temp_inside_c)
                * cold_factor
                * 0.01
            )
            state.eclss.temp_inside_c += (target_temp - state.eclss.temp_inside_c) * dt
