import math

from app.models.station import StationState
from app.simulation.systems.base import BaseSystem
from app.simulation import constants as C


class RoverSystem(BaseSystem):
    def update(self, state: StationState, dt: float) -> None:
        rover = state.rover

        if rover.state in ("moving", "returning"):
            if rover.target is None:
                rover.state = "docked"
                rover.dust_trail_active = False
                return

            tx, tz = rover.target
            rx, rz = rover.position
            dx, dz = tx - rx, tz - rz
            dist = math.sqrt(dx * dx + dz * dz)

            if dist < C.ROVER_ARRIVAL_DISTANCE:
                rover.position = (tx, tz)
                if rover.state == "returning":
                    rover.state = "docked"
                    rover.target = None
                    rover.dust_trail_active = False
                else:
                    # Прибыл в пункт назначения, автоматический возврат
                    rover.state = "returning"
                    rover.target = C.BASE_POSITION
            else:
                move = min(C.ROVER_SPEED * dt, dist)
                nx = rx + (dx / dist) * move
                nz = rz + (dz / dist) * move
                rover.position = (round(nx, 2), round(nz, 2))
                rover.dust_trail_active = True

            rover.battery = max(0.0, rover.battery - C.ROVER_BATTERY_DRAIN * dt)
            if rover.battery <= 0:
                rover.state = "docked"
                rover.dust_trail_active = False
        else:
            rover.dust_trail_active = False
            # Зарядка аккумулятора на стыковке
            rover.battery = min(100.0, rover.battery + 0.5 * dt)
