import * as THREE from 'three'

/**
 * ExhaustPlume — система частиц огня двигателя.
 *
 * Физика лунного вакуума: шлейф быстро расширяется в широкий конус
 * (расширение Прандтля-Майера, нет атмосферного сдерживания).
 * Цвета в стиле гиперголиков: белое ядро → оранжевый → красный → прозрачный.
 *
 * Привязан к позиции сопла двигателя корабля, следует движению shipGroup.
 */
const MAX_PARTICLES = 600
const PLUME_SPREAD  = 0.8      // радиальный разброс (вакуум = широкий, безразмерный)
const PLUME_SPEED   = 13_900   // скорость выхлопа (м/с; было 12 × 1159)
const PARTICLE_LIFE = 0.6      // секунды (короткий в вакууме — газ быстро расширяется и охлаждается)

// Цветовой градиент: горячее ядро → холодный край
const COLOR_HOT  = new THREE.Color(1.0, 0.95, 0.8)   // бело-жёлтый
const COLOR_MID  = new THREE.Color(1.0, 0.5, 0.1)    // оранжевый
const COLOR_COOL = new THREE.Color(0.8, 0.15, 0.05)  // тёмно-красный
const _tmpColor  = new THREE.Color()                  // переиспользуемый объект для update()

export class ExhaustPlume {
  constructor(scene) {
    this.scene = scene
    this._particles = []
    this._pool = []

    // Геометрия
    const positions = new Float32Array(MAX_PARTICLES * 3)
    const colors    = new Float32Array(MAX_PARTICLES * 3)
    const sizes     = new Float32Array(MAX_PARTICLES)

    this._geo = new THREE.BufferGeometry()
    const posAttr  = new THREE.BufferAttribute(positions, 3); posAttr.setUsage(THREE.DynamicDrawUsage)
    const colAttr  = new THREE.BufferAttribute(colors, 3);    colAttr.setUsage(THREE.DynamicDrawUsage)
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);     sizeAttr.setUsage(THREE.DynamicDrawUsage)
    this._geo.setAttribute('position', posAttr)
    this._geo.setAttribute('color',    colAttr)
    this._geo.setAttribute('size',     sizeAttr)

    this._mat = new THREE.PointsMaterial({
      size: 464,    // метры (было 0.4 × 1159; sizeAttenuation сохраняет угловой размер идентичным)
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    })

    this._points = new THREE.Points(this._geo, this._mat)
    this._points.frustumCulled = false
    this.scene.add(this._points)

    // Предварительное выделение пула
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this._pool.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0, maxLife: 0, active: false, idx: i,
      })
    }

    this._emitAccum = 0
  }

  /**
   * @param {number} delta — дельта кадра (сек)
   * @param {THREE.Vector3} nozzleWorldPos — позиция сопла двигателя в мировом пространстве
   * @param {number} rate — частиц/сек (0 = нет выброса)
   * @param {number} thrustFactor — 0–1, влияет на интенсивность/скорость шлейфа
   */
  update(delta, nozzleWorldPos, rate, thrustFactor) {
    // Выброс новых частиц
    if (rate > 0 && nozzleWorldPos) {
      this._emitAccum += rate * delta
      while (this._emitAccum >= 1) {
        this._emitAccum--
        this._emit(nozzleWorldPos, thrustFactor)
      }
    }

    // Обновление живых частиц
    const posArr  = this._geo.attributes.position.array
    const colArr  = this._geo.attributes.color.array
    const sizeArr = this._geo.attributes.size.array

    let visibleCount = 0

    for (const p of this._pool) {
      if (!p.active) {
        // Паркуем за экраном
        posArr[p.idx * 3]     = 0
        posArr[p.idx * 3 + 1] = -1000
        posArr[p.idx * 3 + 2] = 0
        sizeArr[p.idx] = 0
        continue
      }

      p.life -= delta
      if (p.life <= 0) {
        p.active = false
        sizeArr[p.idx] = 0
        continue
      }

      // Физика: нет гравитации в выхлопе (уже на высокой скорости), только расширение
      p.pos.addScaledVector(p.vel, delta)

      // Разброс: частицы расширяются наружу (расширение в вакууме)
      const age = 1 - p.life / p.maxLife  // 0 → 1
      const spread = 1 + age * 2          // расширение со временем

      posArr[p.idx * 3]     = p.pos.x
      posArr[p.idx * 3 + 1] = p.pos.y
      posArr[p.idx * 3 + 2] = p.pos.z

      // Цвет: горячий → средний → холодный за время жизни
      if (age < 0.3) {
        _tmpColor.lerpColors(COLOR_HOT, COLOR_MID, age / 0.3)
      } else {
        _tmpColor.lerpColors(COLOR_MID, COLOR_COOL, (age - 0.3) / 0.7)
      }
      colArr[p.idx * 3]     = _tmpColor.r
      colArr[p.idx * 3 + 1] = _tmpColor.g
      colArr[p.idx * 3 + 2] = _tmpColor.b

      // Размер: растёт по мере расширения частицы в вакууме, затухает в конце
      const sizeFade = age > 0.8 ? 1 - (age - 0.8) / 0.2 : 1
      sizeArr[p.idx] = (0.15 + age * 0.6) * spread * sizeFade

      visibleCount++
    }

    this._geo.attributes.position.needsUpdate = true
    this._geo.attributes.color.needsUpdate    = true
    this._geo.attributes.size.needsUpdate     = true
    this._geo.setDrawRange(0, MAX_PARTICLES)
  }

  _emit(origin, thrustFactor) {
    // Ищем неактивную частицу
    const p = this._pool.find(p => !p.active)
    if (!p) return

    p.active  = true
    p.maxLife = PARTICLE_LIFE * (0.7 + Math.random() * 0.6)
    p.life    = p.maxLife

    // Позиция: у сопла с небольшим случайным джиттером
    p.pos.copy(origin)
    p.pos.x += (Math.random() - 0.5) * 174  // метры (было 0.15 × 1159)
    p.pos.z += (Math.random() - 0.5) * 174

    // Скорость: преимущественно вниз (отрицательный Y в пространстве сцены)
    // с радиальным разбросом (вакуум: широкий конус)
    const speed = PLUME_SPEED * (0.6 + thrustFactor * 0.4) * (0.8 + Math.random() * 0.4)
    const angle = Math.random() * Math.PI * 2
    const radial = PLUME_SPREAD * Math.random() * (0.5 + thrustFactor * 0.5)

    p.vel.set(
      Math.cos(angle) * radial * speed,
      -speed,  // вниз (противоположно тяге)
      Math.sin(angle) * radial * speed,
    )
  }

  dispose() {
    this.scene.remove(this._points)
    this._geo.dispose()
    this._mat.dispose()
  }
}
