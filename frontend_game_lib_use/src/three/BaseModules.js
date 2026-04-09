import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { disposeObject3D } from './disposeUtils.js'
import { SCENE_UNIT_M } from './MoonConfig.js'

// Модули KB3D экспортируются в метрах; SCENE_UNIT_M = 1, поэтому scale = 1.0 (единица).
const KB3D_SCALE = 1 / SCENE_UNIT_M  // = 1.0 (1 единица сцены = 1 метр)
const DUST_COLOR = new THREE.Color(0x665544)  // цвет реголита (переиспользуется в update)

// pos:   [x, z] метры в локальных координатах groundGroup.
// y:     точный локальный Y, захваченный из редактора компоновки — обходит привязку к рельефу.
//        Обязательно при ненулевом rot: после поворота yMinM больше не указывает "вниз"
//        и привязка к рельефу разместит модель на неправильной высоте.
// rot:   [xDeg, yDeg, zDeg] углы Эйлера в градусах, захваченные из редактора компоновки.
// yMinM: используется только при отсутствии y (запасная привязка к рельефу для невращённых модулей).
const MODULE_DEFS = [
  { id: 'habitat',      path: '/models/kb3d_habitat.glb',      pos: [-417.11,  -34.05], y:  2.1796, rot: [ 179.9,  -2.5,  179.4], yMinM: -24.25 },
  { id: 'lab',          path: '/models/kb3d_lab.glb',           pos: [-332.28,   19.22], y:  5.5808, rot: [   0.0,   0.0,    0.0], yMinM: -29.29 },
  { id: 'storage',      path: '/models/kb3d_storage.glb',       pos: [-256.45, -164.21], y:  3.4218, rot: [   0.0,   0.0,    0.0], yMinM: -10.76 },
  // pad: диск/платформа на уровне начала модели (Y=0), опорные ноги снизу, башни сверху.
  { id: 'pad',          path: '/models/kb3d_pad.glb',           pos: [   0.00, -120.00], y:  4.5009, rot: [   0.0,   0.0,    0.0], yMinM:   0.00 },
  { id: 'life_support', path: '/models/kb3d_life_support.glb',  pos: [-224.85,   56.79], y:  4.9130, rot: [-178.5, -11.5, -174.9], yMinM:  -5.03 },
  { id: 'airlock',      path: '/models/kb3d_airlock.glb',       pos: [ -72.35,   27.68], y:  7.9535, rot: [-179.1,  -1.6,  178.7], yMinM:  -4.57 },
  { id: 'energy',       path: '/models/kb3d_energy.glb',        pos: [-189.17, -121.84], y:  1.2048, rot: [   0.0,   0.0,    0.0], yMinM:  -5.10 },
]

export class BaseModules {
  constructor(scene) {
    this.scene = scene
    this.meshByModule = {}   // moduleId → THREE.Group (для OutlinePass)
    this._bodyMeshes  = []   // все листовые меши (для эмиссивных эффектов)
    this._loaded      = 0
    this.onModuleLoaded = null  // callback(moduleId) — SceneManager привязывает к рельефу
  }

  init() {
    const loader = new GLTFLoader()

    for (const def of MODULE_DEFS) {
      loader.load(
        def.path,
        (gltf) => {
          const model = gltf.scene
          model.scale.setScalar(KB3D_SCALE)
          model.userData.moduleId = def.id

          // Насколько поднять модель, чтобы её основание стояло на рельефе, а не центр.
          // Начала координат KB3D в геометрическом центре → yMinM отрицательный (напр. -24.25м).
          // Сохраняем положительное смещение в единицах сцены, чтобы _snapToTerrain мог использовать.
          // Если сохранён запечённый Y — сигнализируем SceneManager пропустить привязку к рельефу.
          // Без этого привязка использует yBelowOrigin из невращённой геометрии, что
          // неверно после любого существенного поворота (напр. переворот на 180°).
          if (def.y != null) {
            model.userData.fixedY = def.y
          } else {
            model.userData.yBelowOrigin = Math.abs(def.yMinM ?? 0) * KB3D_SCALE
          }

          // Позиция в метрах (SCENE_UNIT_M = 1 → прямое присвоение)
          if (def.pos) {
            model.position.x = def.pos[0] * KB3D_SCALE
            model.position.z = def.pos[1] * KB3D_SCALE
          }

          // Поворот, захваченный из редактора компоновки (градусы → радианы)
          if (def.rot) {
            const D = Math.PI / 180
            model.rotation.set(def.rot[0] * D, def.rot[1] * D, def.rot[2] * D)
          }

          model.traverse((child) => {
            if (child.isMesh) {
              child.castShadow    = true
              child.receiveShadow = true
              child.frustumCulled = false
              child.userData.moduleId = def.id
              this._bodyMeshes.push(child)
            }
          })

          this.scene.add(model)
          this.meshByModule[def.id] = model
          this._loaded++

          // SceneManager привяжет эту модель к рельефу
          this.onModuleLoaded?.(def.id)

          console.log(`[BaseModules] ${def.id} loaded`)
        },
        undefined,
        () => console.warn(`[BaseModules] ${def.id} not found, skipping`)
      )
    }
  }

  dispose() {
    for (const model of Object.values(this.meshByModule)) {
      disposeObject3D(model)
      this.scene.remove(model)
    }
    this.meshByModule = {}
    this._bodyMeshes = []
    this._loaded = 0
  }

  getMeshByModuleId(id) {
    return this.meshByModule[id] ?? null
  }

  update(stationState) {
    if (!stationState || this._loaded === 0) return

    const shelterOn = stationState.shelter_mode
    const o2 = stationState.eclss?.o2_level ?? 100
    const dustLevel = stationState.dust?.contamination ?? 0
    const o2Pulse = (Math.sin(Date.now() * 0.005) + 1) * 0.5
    const shelterPulse = (Math.sin(Date.now() * 0.002) + 1) * 0.5  // slow 0–1

    for (const mesh of this._bodyMeshes) {
      if (!mesh?.material) continue
      const mat = mesh.material

      if (shelterOn) {
        // Режим укрытия: оранжевый пульс (приоритет над всем)
        if (mat.emissive !== undefined) {
          mat.emissive.set(0xff4400)
          mat.emissiveIntensity = 0.45 + shelterPulse * 0.35
        } else {
          if (!mat._origColor) mat._origColor = mat.color.clone()
          mat.color.set(0xff6622)
        }
      } else if (o2 < 30 && mesh.userData.moduleId === 'habitat') {
        // Критический O₂: красный пульс на жилом модуле
        if (mat.emissive !== undefined) {
          mat.emissive.set(0xff0000)
          mat.emissiveIntensity = o2Pulse * 0.4
        }
        if (mat._origColor) { mat.color.copy(mat._origColor); mat._origColor = null }
      } else if (dustLevel > 0.01 && mesh.userData.moduleId === 'energy') {
        // Пыль на солнечных панелях: затемнение к цвету реголита
        if (!mat._origCleanColor) mat._origCleanColor = mat.color.clone()
        mat.color.copy(mat._origCleanColor).lerp(DUST_COLOR, dustLevel * 0.7)
        if (mat.metalness !== undefined) {
          if (mat._origMetalness == null) mat._origMetalness = mat.metalness
          mat.metalness = mat._origMetalness * (1.0 - dustLevel * 0.6)
        }
        if (mat.emissive !== undefined) mat.emissiveIntensity = 0
        if (mat._origColor) { mat.color.copy(mat._origColor); mat._origColor = null }
      } else {
        // Нормальное состояние: сброс всех эффектов
        if (mat.emissive !== undefined) mat.emissiveIntensity = 0
        if (mat._origColor) { mat.color.copy(mat._origColor); mat._origColor = null }
        if (mat._origCleanColor) { mat.color.copy(mat._origCleanColor); mat._origCleanColor = null }
        if (mat._origMetalness != null) { mat.metalness = mat._origMetalness; mat._origMetalness = null }
      }
    }
  }
}
