import * as THREE from 'three'

// Земля: солнце под малым углом для драматических теней рельефа (1 единица = 1 м)
const GROUND_SUN = new THREE.Vector3(580, 406, -464)    // было (0.5, 0.35, -0.4) × 1159
// Орбита: солнце освещает обращённую к базе сторону Луны
const ORBITAL_SUN = new THREE.Vector3(927_200, 2_318_000, 1_738_500)

// Интенсивность освещения: день / ночь
const SUN_DAY_INTENSITY   = 2.5
const SUN_NIGHT_INTENSITY = 0.05   // только земной блеск
const AMB_DAY_INTENSITY   = 0.03
const AMB_NIGHT_INTENSITY = 0.008

export class Lighting {
  constructor(scene) {
    this.scene = scene
    this.sun = null
    this._ambient = null
    this._earthshine = null
    this._targetPos = GROUND_SUN.clone()
    this._solarFactor = 1.0
  }

  init() {
    this.sun = new THREE.DirectionalLight(0xfff5e0, SUN_DAY_INTENSITY)
    this.sun.position.copy(GROUND_SUN)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.width = 4096
    this.sun.shadow.mapSize.height = 4096
    // Фрустум теней охватывает территорию базы (~600 м радиус; 1 единица = 1 м)
    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = 2000
    this.sun.shadow.camera.left   = -580
    this.sun.shadow.camera.right  =  580
    this.sun.shadow.camera.top    =  580
    this.sun.shadow.camera.bottom = -580
    this.sun.shadow.bias = -0.00001
    this.scene.add(this.sun)

    // На Луне нет атмосферы — минимальное рассеянное освещение (только отражённый свет поверхности)
    this._ambient = new THREE.AmbientLight(0x202840, AMB_DAY_INTENSITY)
    this.scene.add(this._ambient)

    // Земной блеск: Земля отражает солнечный свет на поверхность Луны (~0.1 люкс против 130000 люкс солнца)
    this._earthshine = new THREE.HemisphereLight(0x4060a0, 0x1a1a14, 0.04)
    this.scene.add(this._earthshine)
  }

  setMode(mode) {
    this._targetPos.copy(mode === 'orbital' ? ORBITAL_SUN : GROUND_SUN)
  }

  /** @param {number} delta - frame delta (сек)
   *  @param {number} [solarFactor=1] - 0.0=ночь, 1.0=день (из бэкенда) */
  update(delta, solarFactor) {
    if (!this.sun) return

    // Плавная позиция
    this.sun.position.lerp(this._targetPos, Math.min(1, delta * 3))

    // Плавный переход интенсивности к целевому solar_factor
    if (solarFactor != null) {
      this._solarFactor += (solarFactor - this._solarFactor) * Math.min(1, delta * 2)
    }
    const sf = this._solarFactor

    this.sun.intensity = SUN_NIGHT_INTENSITY + (SUN_DAY_INTENSITY - SUN_NIGHT_INTENSITY) * sf
    if (this._ambient) {
      this._ambient.intensity = AMB_NIGHT_INTENSITY + (AMB_DAY_INTENSITY - AMB_NIGHT_INTENSITY) * sf
    }
    if (this._earthshine) {
      // Земной блеск ярче ночью (обратная зависимость)
      this._earthshine.intensity = 0.02 + (1.0 - sf) * 0.06
    }
  }
}
