import * as THREE from 'three'
import { MOON_RADIUS, MOON_CENTER_Y, GM_MOON, SCENE_UNIT_M, SAT_VISUAL_ACCEL, TB_POSITION_OFFSET } from './MoonConfig.js'

/**
 * Satellite — кеплерова орбита с центром в реальном центре Луны.
 *
 * Орбитальные элементы:
 *   inclination — угол между плоскостью орбиты и экваториальной плоскостью XZ (радианы)
 *                 π/2 = полярная, проходит прямо над базой (полюс +Y)
 *   raan        — Прямое Восхождение Восходящего Узла: вращает орбитальную плоскость
 *                 вокруг оси +Y (радианы). Даёт каждому спутнику отдельную плоскость,
 *                 при этом все проходят вблизи базы.
 */
export class Satellite {
  constructor(scene, params = {}) {
    this.scene = scene
    this.id    = params.id ?? 'sat-1'

    this.orbitAltitude = params.altitude ?? 92_720
    this.orbitRadius   = MOON_RADIUS + this.orbitAltitude
    this.eccentricity  = params.eccentricity ?? 0.02
    this.inclination   = params.inclination  ?? Math.PI / 2
    this.raan          = params.raan         ?? 0
    this.phase         = params.phase        ?? 0

    // Третий закон Кеплера
    const r_m   = this.orbitRadius * SCENE_UNIT_M
    const T_real = 2 * Math.PI * Math.sqrt(r_m ** 3 / GM_MOON)
    this.period  = T_real / SAT_VISUAL_ACCEL

    this.angle = this.phase
    this.group = new THREE.Group()
    this.group.userData.moduleId = this.id

    this._buildMesh()
    scene.add(this.group)
  }

  _buildMesh() {
    const bodyMat   = new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.7, roughness: 0.3 })
    const panelMat  = new THREE.MeshStandardMaterial({ color: 0x1a3a6a, metalness: 0.4, roughness: 0.5, side: THREE.DoubleSide })
    const antennaMat= new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.8, roughness: 0.2 })

    const s = 347.7  // визуальное преувеличение (~0.3 × 1159)
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5*s, 1*s, 1*s), bodyMat)
    this.group.add(body)

    const panelGeo = new THREE.PlaneGeometry(3.5*s, 0.8*s)
    const panelL = new THREE.Mesh(panelGeo, panelMat)
    panelL.position.set(-3*s, 0, 0); panelL.rotation.y = Math.PI / 2
    this.group.add(panelL)

    const panelR = new THREE.Mesh(panelGeo, panelMat)
    panelR.position.set(3*s, 0, 0); panelR.rotation.y = Math.PI / 2
    this.group.add(panelR)

    const antenna = new THREE.Mesh(new THREE.ConeGeometry(0.4*s, 1*s, 8), antennaMat)
    antenna.position.set(0, 1*s, 0)
    this.group.add(antenna)
  }

  getPosition() { return this.group.position }

  update(delta) {
    this.angle += (Math.PI * 2 / this.period) * delta

    const a = this.orbitRadius
    const b = a * Math.sqrt(1 - this.eccentricity ** 2)

    // Позиция в орбитальной плоскости (перифокальная система, орбита в XZ при incl=0)
    const ox = a * Math.cos(this.angle)
    const oz = b * Math.sin(this.angle)

    // 1. Применяем наклонение вокруг оси X → наклоняет орбиту к +Y (полюс базы)
    const cosI = Math.cos(this.inclination)
    const sinI = Math.sin(this.inclination)
    const px = ox
    const py = -oz * sinI
    const pz =  oz * cosI

    // 2. Применяем RAAN — вращаем всю орбитальную плоскость вокруг оси +Y
    const cosR = Math.cos(this.raan)
    const sinR = Math.sin(this.raan)
    const fx =  px * cosR + pz * sinR
    const fz = -px * sinR + pz * cosR

    // 3. Размещаем относительно реального центра Луны (TB_POSITION_OFFSET)
    this.group.position.set(
      fx + TB_POSITION_OFFSET[0],
      MOON_CENTER_Y + py,
      fz + TB_POSITION_OFFSET[1],
    )

    // Ориентация по направлению движения (касательная)
    const tx = -a * Math.sin(this.angle)
    const tz =  b * Math.cos(this.angle)
    const tzI = tz * cosI
    const txR = tx * cosR + tzI * sinR
    const tzR =-tx * sinR + tzI * cosR
    this.group.rotation.y = Math.atan2(txR, tzR)
  }

  dispose() {
    this.scene.remove(this.group)
    this.group.traverse(child => {
      if (child.isMesh) { child.geometry.dispose(); child.material.dispose() }
    })
  }
}
