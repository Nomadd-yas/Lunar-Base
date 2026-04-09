import * as THREE from 'three'
import { PAD_RADIUS } from './MoonConfig.js'

/**
 * PadDustEffect — лунный реголит, выдуваемый выхлопом двигателя.
 *
 * Лунная физика: нет атмосферы, поэтому пыль следует баллистическим траекториям.
 * Частицы выбрасываются радиально от центра площадки, движутся по прямым линиям
 * (без клубов дыма), дугой под лунной гравитацией (1.62 м/с²).
 * Реголит — мелкий серый порошок (~70 мкм средний размер зерна).
 *
 * ПРИМЕЧАНИЕ: Позиции частиц используют визуальный масштаб для видимости.
 * При научном масштабе (1 единица = 1159м) отдельные зёрна были бы суб-пиксельными.
 * Поведение физически корректно (баллистика, без сопротивления), масштаб стилизован.
 */
const MAX_PARTICLES  = 400
const EJECT_SPEED    = 6       // скорость радиального выброса (визуальный масштаб)
const LUNAR_GRAVITY  = -1.62   // м/с² (визуальный масштаб, не единицы сцены)
const PARTICLE_LIFE  = 2.5     // секунды (баллистическая дуга)

// Диапазон цвета реголита (от серого до светло-коричневого)
const COLOR_LIGHT = new THREE.Color(0.55, 0.52, 0.48)
const COLOR_DARK  = new THREE.Color(0.3, 0.28, 0.25)
const _tmpColor   = new THREE.Color()                 // переиспользуемый для update()

export class PadDustEffect {
  constructor(scene) {
    this.scene = scene
    this._pool = []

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
      size: 0.25,
      vertexColors: true,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      sizeAttenuation: true,
    })

    this._points = new THREE.Points(this._geo, this._mat)
    this._points.frustumCulled = false
    this.scene.add(this._points)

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
   * @param {number} delta
   * @param {THREE.Vector3} padCenter — центр поверхности площадки в мировом пространстве
   * @param {number} intensity — 0–1 интенсивность выброса пыли
   */
  update(delta, padCenter, intensity) {
    // Выброс
    if (intensity > 0.05 && padCenter) {
      const rate = intensity * 120  // до 120 частиц/сек при полной интенсивности
      this._emitAccum += rate * delta
      while (this._emitAccum >= 1) {
        this._emitAccum--
        this._emit(padCenter, intensity)
      }
    }

    // Обновление частиц
    const posArr  = this._geo.attributes.position.array
    const colArr  = this._geo.attributes.color.array
    const sizeArr = this._geo.attributes.size.array

    for (const p of this._pool) {
      if (!p.active) {
        posArr[p.idx * 3 + 1] = -1000
        sizeArr[p.idx] = 0
        continue
      }

      p.life -= delta
      if (p.life <= 0) {
        p.active = false
        sizeArr[p.idx] = 0
        continue
      }

      // Баллистическая траектория: скорость + гравитация
      p.vel.y += LUNAR_GRAVITY * delta
      p.pos.addScaledVector(p.vel, delta)

      // Столкновение с землёй: отскок с потерей энергии или остановка
      if (p.pos.y < padCenter.y - 0.1) {
        p.pos.y = padCenter.y - 0.1
        p.vel.y *= -0.2  // слабый отскок (мелкая пыль)
        p.vel.x *= 0.5
        p.vel.z *= 0.5
        if (Math.abs(p.vel.y) < 0.1) {
          p.active = false
          continue
        }
      }

      const age = 1 - p.life / p.maxLife

      posArr[p.idx * 3]     = p.pos.x
      posArr[p.idx * 3 + 1] = p.pos.y
      posArr[p.idx * 3 + 2] = p.pos.z

      // Цвет: небольшая вариация между светлым и тёмным реголитом
      _tmpColor.lerpColors(COLOR_DARK, COLOR_LIGHT, p._colorT)
      colArr[p.idx * 3]     = _tmpColor.r
      colArr[p.idx * 3 + 1] = _tmpColor.g
      colArr[p.idx * 3 + 2] = _tmpColor.b

      // Размер: начинает маленьким, растёт по мере расширения облака, затухает в конце
      const fade = age > 0.7 ? 1 - (age - 0.7) / 0.3 : 1
      sizeArr[p.idx] = (0.1 + age * 0.5) * fade
    }

    this._geo.attributes.position.needsUpdate = true
    this._geo.attributes.color.needsUpdate    = true
    this._geo.attributes.size.needsUpdate     = true
  }

  _emit(padCenter, intensity) {
    const p = this._pool.find(p => !p.active)
    if (!p) return

    p.active  = true
    p.maxLife = PARTICLE_LIFE * (0.6 + Math.random() * 0.8)
    p.life    = p.maxLife
    p._colorT = Math.random()  // случайный оттенок реголита

    // Позиция: на поверхности площадки со случайным смещением
    const padRadius = PAD_RADIUS  // ~15м реальный радиус площадки (0.013 единиц сцены)
    const angle = Math.random() * Math.PI * 2
    const r = Math.random() * padRadius * 0.8
    p.pos.set(
      padCenter.x + Math.cos(angle) * r,
      padCenter.y,
      padCenter.z + Math.sin(angle) * r,
    )

    // Скорость: радиально наружу + дуга вверх
    // В вакууме: прямые баллистические линии, без сопротивления
    const speed = EJECT_SPEED * (0.4 + intensity * 0.6) * (0.5 + Math.random() * 1.0)
    const upAngle = 0.2 + Math.random() * 0.6  // угол возвышения 10°–45°
    p.vel.set(
      Math.cos(angle) * speed * Math.cos(upAngle),
      speed * Math.sin(upAngle),
      Math.sin(angle) * speed * Math.cos(upAngle),
    )
  }

  dispose() {
    this.scene.remove(this._points)
    this._geo.dispose()
    this._mat.dispose()
  }
}
