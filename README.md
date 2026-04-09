# Lunar Base — Цифровой двойник лунной станции

Интерактивный 3D-цифровой двойник лунной базы с параметрическим каскадом систем жизнеобеспечения, WebSocket-телеметрией в реальном времени, управлением ровером и изоляцией пользователей через UUID-комнаты.

## Ключевые возможности

- **Параметрический каскад** — 8 взаимосвязанных систем: пыль → энергия → O₂ → CO₂ → температура, радиация → укрытие, давление
- **Лунный цикл день/ночь** — полный цикл 29.53 земных суток; солнечные панели и освещение реагируют на фазу
- **3D-сцена** — рельеф Луны, модули базы, луноход с NavMesh-навигацией, спутники на орбите
- **Управление через UI** — солнечная вспышка, пылевая буря, запуск/посадка корабля, пробой корпуса, сценарии
- **Управление временем** — ускорение симуляции: ⏸ / 1× / 10× / 100× / 1000×
- **Телеметрия** — графики уровней ресурсов в реальном времени (uPlot)
- **Мультипользовательские комнаты** — каждая вкладка браузера получает изолированную UUID-комнату
- **Двуязычный интерфейс** — русский (по умолчанию) и английский (vue-i18n)

## Открытые данные

| Параметр | Значение | Источник |
|---|---|---|
| Фоновая радиация | 26 мкЗв/ч | NASA LRO / CRaTER (Zeitlin et al., 2013) |
| Температура поверхности ночью | −233 °C | NASA LRO DIVINER Radiometer |
| Температура поверхности днём (тень) | −173 °C | NASA LRO DIVINER Radiometer |
| Синодический период Луны | 29.53 земных суток (2 551 392 с) | JPL DE430 |
| Скорость ГКИ-радиации | ~0.6 мЗв/сут | ESA / NASA данные (HEND, CRaTER) |

## Требования

| Инструмент | Версия |
|---|---|
| Python | 3.10+ |
| uv | последняя (`pip install uv`) |
| Node.js | 18+ |

## Установка

```bash
# 1. Зависимости Python
uv sync

# 2. Зависимости фронтенда
cd frontend_game_lib_use && npm install && cd ..
```

### 3D-модели (обязательно)

Модели базы распространяются по коммерческой лицензии и не хранятся в репозитории.
Организаторы получат прямую ссылку от команды.

Скачайте архив и распакуйте 7 файлов в папку:

```text
frontend_game_lib_use/public/models/
├── kb3d_airlock.glb
├── kb3d_energy.glb
├── kb3d_habitat.glb
├── kb3d_lab.glb
├── kb3d_life_support.glb
├── kb3d_pad.glb
└── kb3d_storage.glb
```

Остальные файлы в папке (`our_moon.glb`, `tranquillity_base.glb`, `lunar_rover_lunokhod.glb` и др.) уже есть в репозитории.

## Запуск (режим разработки)

Откройте два терминала:

**Терминал 1 — бэкенд:**
```bash
uv run uvicorn main:app --host 0.0.0.0 --port 8002 --reload
```

**Терминал 2 — dev-сервер фронтенда:**
```bash
cd frontend_game_lib_use && npm run dev
```

Откройте <http://localhost:3001>

## Запуск (production-сборка)

```bash
cd frontend_game_lib_use && npm run build && cd ..
uv run uvicorn main:app --host 0.0.0.0 --port 8002
```

Откройте <http://localhost:8002>

## Переменные окружения

Создайте файл `frontend_game_lib_use/.env` (для разработки):
```env
VITE_BACKEND_URL=http://localhost:8002
```

Для production (`frontend_game_lib_use/.env.production`):
```env
VITE_BACKEND_URL=https://your-backend-domain.com
```

## Структура проекта

```text
lunar_base/
├── app/                          # Бэкенд FastAPI + движок симуляции
│   ├── api/
│   │   ├── routes.py             # REST: /api/state/{room_id}, /api/rooms
│   │   └── websocket.py          # WS: /ws/sim/{room_id}
│   ├── models/                   # Pydantic-модели состояния
│   │   ├── station.py            # StationState (day_phase, shelter_manual)
│   │   ├── eclss.py              # EclssState (solar_factor, O₂, CO₂, H₂O)
│   │   ├── rover.py              # RoverState
│   │   ├── environment.py        # RadiationState, PressureState
│   │   └── events.py             # ActionEvent enum
│   ├── services/
│   │   └── room_manager.py       # UUID-комнаты, TTL 5 минут
│   └── simulation/
│       ├── engine.py             # SimulationEngine (time_scale, broadcast)
│       ├── cascade.py            # Цепочка систем, обработка событий
│       ├── scenarios.py          # 5 сценариев (nominal, dust_storm, ...)
│       ├── constants.py          # Все физические константы
│       └── systems/              # Отдельные системы-процессоры
│           ├── energy.py         # Солнечные панели + лунный день/ночь
│           ├── atmosphere.py     # O₂/CO₂ + water_factor
│           ├── water.py          # H₂O + электролиз
│           ├── thermal.py        # Температура + outside_temp
│           ├── radiation.py      # Радиация + авто-укрытие
│           ├── dust.py           # Запыление панелей
│           ├── rover.py          # Движение ровера + NavMesh
│           └── pressure.py       # Давление + утечки -> O₂/температура
├── frontend_game_lib_use/        # Фронтенд Vue 3 + Three.js
│   ├── public/models/            # 3D-модели GLB (модули базы, луноход)
│   └── src/
│       ├── three/                # 3D-движок
│       │   ├── SceneManager.js   # Оркестратор: RTS-камера, render loop
│       │   ├── LunarTerrain.js   # Рельеф (heightmap)
│       │   ├── BaseModules.js    # Модули базы + деградация от пыли
│       │   ├── RoverModel.js     # Луноход + NavMesh-навигация
│       │   ├── RoverTrajectory.js# Линия пути по NavMesh
│       │   ├── RadiationOverlay.js# GLSL-шейдер: тепловая карта радиации
│       │   ├── Lighting.js       # Освещение + solar_factor (день/ночь)
│       │   ├── PhysicsWorld.js   # Rapier3D terrain collider (4x decimation)
│       │   ├── NavMeshWorld.js   # Recast Navigation WASM
│       │   └── ParticleSystem.js # Пыль, выхлоп двигателей
│       ├── components/hud/
│       │   ├── TopBar.vue        # Время, сценарии, скорость симуляции
│       │   ├── ResourceBars.vue  # 5 шкал: O₂, CO₂, H₂O, энергия, давление
│       │   ├── BottomActionBar.vue# Кнопки событий
│       │   ├── TelemetryChart.vue # Графики ресурсов (uPlot)
│       │   └── EventAlerts.vue   # Всплывающие уведомления о событиях
│       ├── composables/
│       │   └── useWebSocket.js   # WS + UUID-комнаты
│       ├── stores/simulation.js  # Pinia (центральное состояние)
│       └── i18n/{en,ru}.js       # Переводы (80+ ключей)
├── docs/                         # Проблематика, решение, метрики
├── tools/                        # zone_painter.py, split_from_zones.py
├── main.py                       # Точка входа FastAPI
└── pyproject.toml
```

## Управление симуляцией

| Действие | Способ |
|---|---|
| Камера: панорамирование | ЛКМ + перетаскивание |
| Камера: поворот | ПКМ + перетаскивание |
| Камера: WASD | Клавиши W / A / S / D |
| Масштаб | Колесо мыши |
| Выбрать модуль | Клик по зданию |
| Отправить луноход | Кнопка «Луноход» → клик по рельефу |
| Смена языка | Кнопка RU / EN в верхней панели |
| Ускорение времени | Кнопки ⏸ 1x 10x 100x 1000x |
| Загрузить сценарий | Выпадающий список в верхней панели |

## Сценарии

| Сценарий | Описание |
|---|---|
| `nominal` | Штатный режим, все системы в норме |
| `dust_storm` | Запыление 80%, луноход выехал, энергия падает |
| `solar_flare` | Активная вспышка, укрытие включено, радиация >500 мкЗв/ч |
| `lunar_night` | Фаза ночи, солнечные панели не работают, батарея 40% |
| `emergency` | Вода 200 л, O₂ 30%, пробой корпуса, ночь |

## API

```
GET  /api/state/{room_id}   — текущее состояние симуляции
GET  /api/rooms             — список активных комнат
WS   /ws/sim/{room_id}      — WebSocket: телеметрия + события
```

### Формат события (клиент → сервер):
```json
{ "event_type": "solar_flare",    "params": {} }
{ "event_type": "set_time_scale", "params": { "scale": 100 } }
{ "event_type": "load_scenario",  "params": { "name": "dust_storm" } }
{ "event_type": "hull_breach",    "params": {} }
{ "event_type": "send_rover",     "params": { "target": [1738.5, 1970.3] } }
```
