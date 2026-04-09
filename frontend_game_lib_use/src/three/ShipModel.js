import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { disposeObject3D } from './disposeUtils.js'
import * as THREE from 'three'
import { LaunchSequence } from './LaunchSequence.js'
import { ExhaustPlume }   from './ExhaustPlume.js'
import { PadDustEffect }  from './PadDustEffect.js'
import { BASE_SCALE, BASE_Y_OFFSET, SCENE_UNIT_M } from './MoonConfig.js'

const SCALE    = BASE_SCALE
const Y_OFFSET = BASE_Y_OFFSET

// Позиция корабля, захваченная из редактора компоновки (метры, локальные координаты groundGroup)
const PAD_POS_M = [-127.12, -373.29]   // [x, z]
const PAD_Y     =    3.0528            // запечённый Y — пропускает привязку к рельефу (как fixedY в BaseModules)

export class ShipModel {
  constructor(scene) {
    this.scene    = scene
    this.shipGroup = new THREE.Group()
    this.padGroup  = new THREE.Group()
    this.bounds   = null
    this._loaded  = 0
    this.onLoaded = null
    this._disposed = false

    this.sequence = new LaunchSequence(this.shipGroup)
    this.exhaust  = new ExhaustPlume(scene)
    this.padDust  = new PadDustEffect(scene)

    // Вычисленные позиции для эффектов (устанавливаются после загрузки габаритов)
    this._nozzleOffset = new THREE.Vector3(0, -0.02, 0)  // относительно shipGroup, обновляется из габаритов
    this._nozzleWorld  = new THREE.Vector3()             // переиспользуемый для update()
    this._padCenter    = new THREE.Vector3(0, 0, 0)     // по умолчанию, обновляется из габаритов
  }

  init() {
    this._disposed = false
    const loader = new GLTFLoader()

    this._loadModule(loader, '/models/module_ship.glb', 'ship', this.shipGroup)
    // Размещаем корабль на посадочной площадке (запечено из редактора компоновки)
    this.shipGroup.position.x = PAD_POS_M[0] / SCENE_UNIT_M
    this.shipGroup.position.z = PAD_POS_M[1] / SCENE_UNIT_M
    this.shipGroup.userData.fixedY = PAD_Y  // SceneManager._snapToTerrain учитывает это
    // Сообщаем LaunchSequence, где находится посадочная площадка
    this.sequence._baseX = this.shipGroup.position.x
    this.sequence._baseZ = this.shipGroup.position.z

    fetch('/models/module_bounds.json')
      .then(r => r.json())
      .then(data => {
        for (const b of Object.values(data)) {
          b.bbox_min = b.bbox_min.map((v, i) => v * SCALE + (i === 1 ? Y_OFFSET : 0))
          b.bbox_max = b.bbox_max.map((v, i) => v * SCALE + (i === 1 ? Y_OFFSET : 0))
          b.center   = b.center.map((v, i) => v * SCALE + (i === 1 ? Y_OFFSET : 0))
          b.size     = b.size.map(v => v * SCALE)
          if (b.surface_y != null) b.surface_y = b.surface_y * SCALE + Y_OFFSET
        }
        this.bounds = data

        // Устанавливаем позицию сопла = нижняя точка ограничивающего прямоугольника корабля
        if (data.ship) {
          this._nozzleOffset.set(
            data.ship.center[0],
            data.ship.bbox_min[1],
            data.ship.center[2],
          )
        }
        // Устанавливаем центр площадки из габаритов
        if (data.pad) {
          this._padCenter.set(
            data.pad.center[0],
            data.pad.surface_y ?? data.pad.center[1],
            data.pad.center[2],
          )
        }
      })
      .catch(() => console.warn('[ShipModel] module_bounds.json not found'))
  }

  _loadModule(loader, path, id, group) {
    loader.load(path, (gltf) => {
      const model = gltf.scene
      model.scale.setScalar(SCALE)
      model.position.y = Y_OFFSET
      model.userData.moduleId = id
      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow    = true
          child.receiveShadow = true
          child.userData.moduleId = id
        }
      })
      group.add(model)
      this.scene.add(group)
      this._loaded++
      this.onLoaded?.(id)
    }, undefined, () => console.warn(`[ShipModel] ${path} not found, skipping`))
  }

  getMeshById(id) {
    if (id === 'ship') return this.shipGroup
    return null
  }

  getAllMeshes() {
    const out = []
    if (this.shipGroup.children.length) out.push(this.shipGroup)
    return out
  }

  update(delta) {
    if (this._disposed) return
    this.sequence.update(delta)

    // Мировая позиция сопла = смещение сопла + позиция shipGroup
    this._nozzleWorld.copy(this._nozzleOffset).add(this.shipGroup.position)

    // Шлейф выхлопа
    this.exhaust.update(
      delta,
      this._nozzleWorld,
      this.sequence.exhaustRate,
      this.sequence.thrust / 100,
    )

    // Пыль на площадке
    this.padDust.update(
      delta,
      this._padCenter,
      this.sequence.dustIntensity,
    )
  }

  getDockingInfo() {
    if (!this.bounds) return null
    return { ship: this.bounds.ship ?? null, pad: this.bounds.pad ?? null }
  }

  dispose() {
    this._disposed = true
    this.exhaust.dispose()
    this.padDust.dispose()
    for (const group of [this.shipGroup, this.padGroup]) {
      disposeObject3D(group)
      group.clear()
      this.scene.remove(group)
    }
    this._loaded = 0
    this.bounds = null
  }

  reset() {
    this._disposed = false
    this._loaded = 0
    this.bounds = null
  }
}
