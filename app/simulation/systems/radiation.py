from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class RadiationSystem(BaseSystem):
    def update(self, state: StationState, dt: float) -> None:
        rad = state.radiation

        if rad.solar_flare_active:
            rad.level_usv = min(1000.0, rad.level_usv + C.FLARE_RISE_RATE * dt)
            rad.flare_remaining_s -= dt
            if rad.flare_remaining_s <= 0:
                rad.solar_flare_active = False
                rad.flare_remaining_s = 0.0
        else:
            rad.level_usv = max(C.BASE_RADIATION, rad.level_usv - C.FLARE_DECAY_RATE * dt)

        # Автоматический режим укрытия (не перезаписывает ручной)
        if rad.level_usv >= C.SHELTER_THRESHOLD:
            state.shelter_mode = True
        elif rad.level_usv <= C.SHELTER_RELEASE_THRESHOLD and not rad.solar_flare_active:
            # Снимаем только автоматический shelter, ручной оставляем
            if not state.shelter_manual:
                state.shelter_mode = False

        # Зона радиационной опасности
        if rad.level_usv < 10:
            rad.zone = "green"
        elif rad.level_usv < 100:
            rad.zone = "yellow"
        else:
            rad.zone = "red"
