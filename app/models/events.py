from enum import Enum

from pydantic import BaseModel


class EventType(str, Enum):
    SEND_ROVER = "send_rover"
    RETURN_ROVER = "return_rover"
    SOLAR_FLARE = "solar_flare"
    CLEAN_PANELS = "clean_panels"
    ACTIVATE_SHELTER = "activate_shelter"
    DEACTIVATE_SHELTER = "deactivate_shelter"
    SHIP_FUELING = "ship_fueling"
    SHIP_LAUNCH = "ship_launch"
    SHIP_LAND = "ship_land"
    SHIP_DOCKED = "ship_docked"
    HULL_BREACH = "hull_breach"
    SEAL_BREACH = "seal_breach"
    LOAD_SCENARIO = "load_scenario"
    SET_TIME_SCALE = "set_time_scale"


class ActionEvent(BaseModel):
    event_type: EventType
    params: dict = {}
