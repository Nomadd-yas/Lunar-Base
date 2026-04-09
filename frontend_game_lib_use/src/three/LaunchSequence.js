/**
 * LaunchSequence — многофазный конечный автомат запуска/посадки корабля.
 * Рефакторинг: анимации значений телеметрии и позиции корабля делегированы GSAP.
 *
 * Запуск:  DOCKED → FUELING → SYSTEMS_CHECK → IGNITION → LIFTOFF → ASCENT → ORBIT
 * Посадка: ORBIT  → DEORBIT_BURN → DESCENT → HOVER → TOUCHDOWN → POST_LANDING → DOCKED
 *
 * GSAP берёт на себя: плавные кривые (power2/power3/elastic), параллельные tweens,
 * onComplete-переходы. Ручные _ease() и progress-счётчик полностью удалены.
 */

import { gsap } from 'gsap'

const ORBIT_ALT = 80    // визуальная высота орбиты (метры)
const HOVER_ALT = 0.30  // высота зависания (метры)

// Длительности фаз (секунды) — вынесены отдельно для удобной настройки
const DUR = {
  FUELING:       10,
  SYSTEMS_CHECK:  3,
  IGNITION:       2.5,
  LIFTOFF:        5,
  ASCENT:         7,
  DEORBIT_BURN:   3,
  DESCENT:        7,
  HOVER:          4,
  TOUCHDOWN:      2.5,
  POST_LANDING:   3,
}

export class LaunchSequence {
  constructor(shipGroup) {
    this.shipGroup = shipGroup
    this.phase     = 'DOCKED'

    // Телеметрия — значения читает UI и ShipModel (exhaust, dust)
    this.fuel      = 0
    this.thrust    = 0
    this.altitude  = 0
    this.velocity  = 0

    // Выходы для эффектов
    this.engineGlow    = 0
    this.exhaustRate   = 0
    this.dustIntensity = 0

    this._lateralDrift = 0
    this._prevAlt      = 0
    this._baseX        = 0
    this._baseZ        = 0

    // Активный GSAP timeline текущей фазы
    this._tl = null

    this.onPhaseChange = null  // callback(newPhase, oldPhase)
  }

  // ── Публичный API ─────────────────────────────────────────────────────────
  get isDocked()    { return this.phase === 'DOCKED' }
  get isInOrbit()   { return this.phase === 'ORBIT' }
  get isAnimating() { return !this.isDocked && !this.isInOrbit }
  get phaseName()   { return this.phase }

  launch() {
    if (this.phase !== 'DOCKED') return
    this._baseX = this.shipGroup.position.x
    this._baseZ = this.shipGroup.position.z
    this._lateralDrift = (Math.random() - 0.5) * 0.023
    this._enterPhase('FUELING')
  }

  dock() {
    if (this.phase !== 'ORBIT') return
    this._enterPhase('DEORBIT_BURN')
  }

  abort() {
    this._killTimeline()
    if (this.altitude > HOVER_ALT) {
      this._setOrbit()
    } else {
      this._setDocked()
    }
  }

  // ── Обновление (вызывается каждый кадр) ──────────────────────────────────
  // GSAP анимирует значения асинхронно через свой rAF.
  // update() нужен только для расчёта velocity (производная altitude по времени).
  update(delta) {
    this.velocity = (this.altitude - this._prevAlt) / Math.max(delta, 0.001)
    this._prevAlt = this.altitude
  }

  // ── Переходы фаз ──────────────────────────────────────────────────────────
  _enterPhase(phase) {
    this._killTimeline()
    const prev = this.phase
    this.phase = phase
    this.onPhaseChange?.(phase, prev)
    this._buildTimeline(phase)
  }

  _killTimeline() {
    if (this._tl) {
      this._tl.kill()
      this._tl = null
    }
  }

  /**
   * Строит GSAP timeline для указанной фазы.
   * '<' — старт одновременно с предыдущим tween (параллельно).
   * Кривые: power2/power3 = плавное ускорение/замедление, linear = равномерно.
   */
  _buildTimeline(phase) {
    const tl = gsap.timeline()
    this._tl = tl

    switch (phase) {

      // ── Заправка ────────────────────────────────────────────────────────
      case 'FUELING':
        tl.to(this, {
          fuel: 100,
          duration: DUR.FUELING,
          ease: 'linear',
          onComplete: () => this._enterPhase('SYSTEMS_CHECK'),
        })
        break

      // ── Проверка систем ─────────────────────────────────────────────────
      case 'SYSTEMS_CHECK':
        // Медленный прогрев двигателя
        tl.to(this, {
          engineGlow: 0.15,
          duration: DUR.SYSTEMS_CHECK,
          ease: 'power1.in',
          onComplete: () => this._enterPhase('IGNITION'),
        })
        break

      // ── Зажигание ───────────────────────────────────────────────────────
      case 'IGNITION':
        tl.to(this, {
          thrust: 30, engineGlow: 0.65, exhaustRate: 80, dustIntensity: 0.3,
          fuel: 99.5,
          duration: DUR.IGNITION,
          ease: 'power2.in',
          // Вибрация корабля — frame-зависима, делаем через onUpdate
          onUpdate: () => {
            const vib = (Math.random() - 0.5) * 0.023 * (this.thrust / 30)
            this.shipGroup.position.x = this._baseX + vib
            this.shipGroup.position.z = this._baseZ + vib
          },
          onComplete: () => this._enterPhase('LIFTOFF'),
        })
        break

      // ── Взлёт ───────────────────────────────────────────────────────────
      case 'LIFTOFF': {
        // Параллельно анимируем: телеметрию + позицию корабля
        tl.to(this, {
          thrust: 100, engineGlow: 1, exhaustRate: 300,
          fuel: 94.5, altitude: 0.58,
          duration: DUR.LIFTOFF,
          ease: 'power3.out',
          onUpdate: () => {
            this.shipGroup.position.y = this.altitude
          },
        })
        tl.to(this, {
          // Пыль быстро гаснет с ростом высоты (занимает ~40% времени фазы)
          dustIntensity: 0,
          duration: DUR.LIFTOFF * 0.4,
          ease: 'power2.in',
        }, '<')
        tl.to(this.shipGroup.position, {
          x: this._baseX + this._lateralDrift,
          duration: DUR.LIFTOFF,
          ease: 'power1.out',
          onComplete: () => this._enterPhase('ASCENT'),
        }, '<')
        break
      }

      // ── Подъём на орбиту ─────────────────────────────────────────────────
      case 'ASCENT': {
        tl.to(this, {
          thrust: 90, fuel: 79.5,
          altitude: ORBIT_ALT,
          exhaustRate: 200,
          duration: DUR.ASCENT,
          ease: 'power2.in',
          onUpdate: () => {
            this.shipGroup.position.y = this.altitude
          },
        })
        tl.to(this.shipGroup.position, {
          x: this._baseX + this._lateralDrift * 4,
          duration: DUR.ASCENT,
          ease: 'power1.in',
          onComplete: () => this._setOrbit(),
        }, '<')
        break
      }

      // ── Торможение перед посадкой ────────────────────────────────────────
      case 'DEORBIT_BURN':
        tl.to(this, {
          thrust: 40, engineGlow: 0.6, exhaustRate: 120,
          fuel: 76.5,
          duration: DUR.DEORBIT_BURN,
          ease: 'power2.in',
          onComplete: () => this._enterPhase('DESCENT'),
        })
        break

      // ── Спуск ───────────────────────────────────────────────────────────
      case 'DESCENT': {
        tl.to(this, {
          altitude: HOVER_ALT,
          fuel: 66.5, exhaustRate: 200,
          duration: DUR.DESCENT,
          ease: 'power2.out',
          onUpdate: () => {
            this.shipGroup.position.y = this.altitude
          },
        })
        // Пыль появляется в конце спуска (последние 30% времени)
        tl.to(this, {
          dustIntensity: 0.9,
          duration: DUR.DESCENT * 0.3,
          ease: 'power2.out',
        }, `>-${DUR.DESCENT * 0.3}`)
        tl.to(this.shipGroup.position, {
          x: this._baseX,
          z: this._baseZ,
          duration: DUR.DESCENT,
          ease: 'power2.out',
          onComplete: () => this._enterPhase('HOVER'),
        }, '<total')
        break
      }

      // ── Зависание ───────────────────────────────────────────────────────
      case 'HOVER': {
        // Небольшие осцилляции — имитируем через onUpdate
        const hoverStart = Date.now()
        tl.to(this, {
          dustIntensity: 0.9,
          duration: DUR.HOVER,
          ease: 'linear',
          onUpdate: () => {
            const t = (Date.now() - hoverStart) / 1000
            this.thrust = 55 + Math.sin(t * Math.PI * 4) * 5
            this.shipGroup.position.x = this._baseX + Math.sin(t * Math.PI * 3) * 0.001
            this.shipGroup.position.z = this._baseZ + Math.cos(t * Math.PI * 2) * 0.001
          },
          onComplete: () => this._enterPhase('TOUCHDOWN'),
        })
        break
      }

      // ── Касание ──────────────────────────────────────────────────────────
      case 'TOUCHDOWN':
        tl.to(this, {
          altitude: 0, thrust: 11,
          engineGlow: 0.24, exhaustRate: 60, dustIntensity: 0.45,
          fuel: 63.5,
          duration: DUR.TOUCHDOWN,
          ease: 'power2.in',
          onUpdate: () => {
            this.shipGroup.position.y = this.altitude
          },
          onComplete: () => this._enterPhase('POST_LANDING'),
        })
        break

      // ── После посадки (охлаждение) ──────────────────────────────────────
      case 'POST_LANDING':
        tl.to(this, {
          thrust: 0, engineGlow: 0, exhaustRate: 0, dustIntensity: 0,
          duration: DUR.POST_LANDING,
          ease: 'power3.out',
          onComplete: () => this._setDocked(),
        })
        break

      default:
        break
    }
  }

  // ── Мгновенные финальные состояния ────────────────────────────────────────
  _setOrbit() {
    this._killTimeline()
    const prev = this.phase
    this.phase = 'ORBIT'
    this.thrust = 0
    this.engineGlow = 0
    this.exhaustRate = 0
    this.dustIntensity = 0
    this.altitude = ORBIT_ALT
    this.shipGroup.position.set(this._baseX + this._lateralDrift * 4, ORBIT_ALT, this._baseZ)
    this.onPhaseChange?.('ORBIT', prev)
  }

  _setDocked() {
    this._killTimeline()
    const prev = this.phase
    this.phase = 'DOCKED'
    this.fuel = 0
    this.thrust = 0
    this.altitude = 0
    this.engineGlow = 0
    this.exhaustRate = 0
    this.dustIntensity = 0
    this.shipGroup.position.set(this._baseX, 0, this._baseZ)
    this.onPhaseChange?.('DOCKED', prev)
  }
}
