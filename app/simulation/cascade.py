from app.models.station import StationState
from app.models.events import ActionEvent, EventType
from app.simulation.systems.rover import RoverSystem
from app.simulation.systems.dust import DustSystem
from app.simulation.systems.energy import EnergySystem
from app.simulation.systems.radiation import RadiationSystem
from app.simulation.systems.atmosphere import AtmosphereSystem
from app.simulation.systems.water import WaterSystem
from app.simulation.systems.thermal import ThermalSystem
from app.simulation.systems.pressure import PressureSystem
from app.simulation import constants as C


class CascadeEngine:
    def __init__(self):
        self.systems = [
            RoverSystem(),
            DustSystem(),
            EnergySystem(),
            RadiationSystem(),
            AtmosphereSystem(),
            WaterSystem(),
            ThermalSystem(),
            PressureSystem(),
        ]

    def update(self, state: StationState, dt: float) -> None:
        for system in self.systems:
            system.update(state, dt)
        state.timestamp += dt

    def apply_event(self, state: StationState, event: ActionEvent) -> None:
        match event.event_type:
            case EventType.SEND_ROVER:
                target = event.params.get("target", list(C.CRATER_POSITION))
                state.rover.state = "moving"
                state.rover.target = (float(target[0]), float(target[1]))
                state.rover.dust_trail_active = True
            case EventType.RETURN_ROVER:
                state.rover.state = "returning"
                state.rover.target = C.BASE_POSITION
            case EventType.SOLAR_FLARE:
                state.radiation.solar_flare_active = True
                state.radiation.flare_remaining_s = C.FLARE_DURATION
            case EventType.CLEAN_PANELS:
                state.dust.cleaning_active = True
            case EventType.ACTIVATE_SHELTER:
                state.shelter_mode = True
                state.shelter_manual = True
            case EventType.DEACTIVATE_SHELTER:
                state.shelter_mode = False
                state.shelter_manual = False

            # ── Пробой / герметизация корпуса ────────────
            case EventType.HULL_BREACH:
                state.pressure.breach_active = True
                state.pressure.seal_active = False
                severity = event.params.get("severity", 0.3)
                state.pressure.integrity = max(
                    0.0, state.pressure.integrity - severity
                )

            case EventType.SEAL_BREACH:
                state.pressure.seal_active = True

            # ── Каскады запуска / посадки корабля ────────────
            case EventType.SHIP_FUELING:
                # Насосы заправки потребляют значительную мощность от базы
                state.ship.phase = "fueling"
                state.ship.fueling_active = True

            case EventType.SHIP_LAUNCH:
                # Зажигание двигателей: огромное облако пыли + кратковременное излучение
                state.ship.phase = "launching"
                state.ship.fueling_active = False
                state.dust.contamination = min(
                    1.0, state.dust.contamination + C.SHIP_LAUNCH_DUST
                )
                state.radiation.level_usv += C.SHIP_LAUNCH_RADIATION

            case EventType.SHIP_LAND:
                # Посадка: пыль от тормозных двигателей
                state.ship.phase = "landing"
                state.dust.contamination = min(
                    1.0, state.dust.contamination + C.SHIP_LAND_DUST
                )

            case EventType.SHIP_DOCKED:
                # После посадки: всё в норме
                state.ship.phase = "docked"
                state.ship.fueling_active = False
