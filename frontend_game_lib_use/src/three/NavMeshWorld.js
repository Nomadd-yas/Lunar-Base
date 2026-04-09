/**
 * NavMeshWorld — Recast Navigation для автономного обхода препятствий ровером.
 *
 * Recast — тот же движок что в Unity/Unreal Engine для NavMesh,
 * портированный в WASM. Строит граф проходимости из геометрии рельефа,
 * затем находит путь A* между двумя точками.
 *
 * Использование:
 *   const nav = new NavMeshWorld()
 *   await nav.init()
 *   nav.buildFromMesh(terrainRoot)          // строит NavMesh из GLB рельефа
 *   const path = nav.findPath(from, to)     // возвращает THREE.Vector3[] или null
 */

import { init as initRecast } from 'recast-navigation'
import { threeToSoloNavMesh } from '@recast-navigation/three'
import * as THREE from 'three'

export class NavMeshWorld {
  constructor() {
    this._ready   = false
    this._navMesh = null
    this._query   = null
  }

  get isReady() { return this._ready && this._navMesh !== null }

  /** Инициализирует WASM Recast. Вызывать один раз перед buildFromMesh. */
  async init() {
    await initRecast()
    this._ready = true
    console.log('[NavMeshWorld] Recast инициализирован')
  }

  /**
   * Строит NavMesh из корня GLB рельефа.
   * terrainRoot — Object3D в world space (с актуальным matrixWorld).
   *
   * Параметры агента (ровер ~2м шириной, высота ~1.5м, крутой склон ~45°):
   *   cs / ch — размер ячейки voxel-сетки (чем меньше — точнее, но медленнее)
   */
  buildFromMesh(terrainRoot) {
    if (!this._ready) {
      console.warn('[NavMeshWorld] Recast не готов')
      return
    }

    // Собираем Three.js Mesh'и из terrainRoot
    const meshes = []
    terrainRoot.updateMatrixWorld(true)
    terrainRoot.traverse(child => {
      if (child.isMesh) meshes.push(child)
    })

    if (meshes.length === 0) {
      console.warn('[NavMeshWorld] Нет мешей для NavMesh')
      return
    }

    try {
      const { navMesh, navMeshQuery, success } = threeToSoloNavMesh(meshes, {
        cs:              4.0,    // размер вокселя XZ (метры); было 1.0 → 16× меньше вокселей
        ch:              1.0,    // высота вокселя (метры); было 0.3
        walkableSlopeAngle: 45,  // максимальный угол подъёма (градусы)
        walkableHeight:  2,      // мин. высота прохода (метры)
        walkableClimb:   1.0,    // максимальный шаг (метры); было 0.5
        walkableRadius:  2.0,    // радиус агента (метры); было 1.5
        maxEdgeLen:      40,     // макс. длина ребра полигона; было 20
        maxSimplificationError: 2.5,  // было 1.5
        minRegionArea:   16,     // мин. площадь региона; было 8
        mergeRegionArea: 40,     // было 20
        maxVertsPerPoly: 6,
        detailSampleDist:       12,   // было 6
        detailSampleMaxError:   2,    // было 1
      })

      if (!success) {
        console.warn('[NavMeshWorld] NavMesh build failed')
        return
      }

      this._navMesh = navMesh
      this._query   = navMeshQuery
      console.log('[NavMeshWorld] NavMesh построен')
    } catch (e) {
      console.warn('[NavMeshWorld] Ошибка построения NavMesh:', e)
    }
  }

  /**
   * Находит путь от from до to (THREE.Vector3, world space).
   * Возвращает массив THREE.Vector3[] — точки пути — или null если путь не найден.
   */
  findPath(from, to) {
    if (!this.isReady) return null

    try {
      const result = this._query.computePath(
        { x: from.x, y: from.y, z: from.z },
        { x: to.x,   y: to.y,   z: to.z   },
      )

      if (!result?.path?.length) return null

      return result.path.map(p => new THREE.Vector3(p.x, p.y, p.z))
    } catch {
      return null
    }
  }

  dispose() {
    this._navMesh?.destroy?.()
    this._query?.destroy?.()
    this._navMesh = null
    this._query   = null
    this._ready   = false
  }
}
