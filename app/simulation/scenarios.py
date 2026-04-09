"""Предустановленные сценарии для демонстрации каскадов."""

from app.models.station import StationState


def _apply(state: StationState, overrides: dict) -> None:
    """Рекурсивно применяет вложенный dict к Pydantic-модели."""
    for key, val in overrides.items():
        if isinstance(val, dict):
            _apply(getattr(state, key), val)
        else:
            setattr(state, key, val)


SCENARIOS: dict[str, dict] = {
    # Штатный режим: свежий старт, утро, все системы в норме
    "nominal": {},

    # Пылевая буря: ровер в поле, панели загрязнены, энергия падает
    "dust_storm": {
        "dust": {"contamination": 0.8, "cleaning_active": False},
        "rover": {
            "state": "moving",
            "target": (1738.5, 1970.3),
            "position": (500.0, 400.0),
            "battery": 60.0,
            "dust_trail_active": True,
        },
        "eclss": {"energy_level": 45.0, "panel_efficiency": 0.24},
    },

    # Солнечная вспышка: радиация 500+ мкЗв, укрытие, повышенный расход энергии
    "solar_flare": {
        "radiation": {
            "level_usv": 550.0,
            "zone": "red",
            "solar_flare_active": True,
            "flare_remaining_s": 20.0,
        },
        "shelter_mode": True,
        "eclss": {"energy_level": 60.0},
    },

    # Лунная ночь: солнца нет, батарея на 40%, температура падает
    "lunar_night": {
        "day_phase": 0.65,
        "eclss": {
            "solar_factor": 0.0,
            "energy_kw": 0.0,
            "energy_level": 40.0,
            "panel_efficiency": 1.0,
            "temp_outside_c": -233.0,
        },
    },

    # Аварийный: мало воды, низкий O₂, пробой корпуса, ночь
    "emergency": {
        "day_phase": 0.7,
        "eclss": {
            "solar_factor": 0.0,
            "energy_kw": 0.0,
            "energy_level": 25.0,
            "o2_level": 30.0,
            "o2_days": 4.4,
            "h2o_liters": 200.0,
            "h2o_days": 2.8,
            "temp_inside_c": 19.0,
            "temp_outside_c": -233.0,
        },
        "pressure": {
            "breach_active": True,
            "integrity": 0.6,
            "pressure_kpa": 72.0,
        },
        "radiation": {"level_usv": 80.0, "zone": "yellow"},
        "shelter_mode": True,
    },
}


def load_scenario(name: str) -> StationState:
    """Создаёт начальное состояние с применением сценарных перезаписей."""
    state = StationState.create_initial()
    overrides = SCENARIOS.get(name)
    if overrides:
        _apply(state, overrides)
    return state
