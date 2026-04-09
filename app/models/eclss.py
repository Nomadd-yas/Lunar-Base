from pydantic import BaseModel


class ECLSSState(BaseModel):
    o2_level: float = 95.0
    o2_days: float = 14.0
    h2o_liters: float = 3200.0
    h2o_days: float = 45.0
    energy_level: float = 85.0
    energy_kw: float = 4.5
    panel_efficiency: float = 1.0
    co2_level: float = 0.04
    temp_inside_c: float = 22.0
    temp_outside_c: float = -173.0
    solar_factor: float = 1.0        # 0.0=ночь, 1.0=день (для синхронизации освещения)
