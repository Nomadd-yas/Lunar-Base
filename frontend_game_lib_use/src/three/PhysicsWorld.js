/**
 * PhysicsWorld — Rapier3D физический мир для лунного рельефа.
 *
 * Строит trimesh-коллайдер из УПРОЩЁННОЙ геометрии рельефа (каждый 4-й треугольник)
 * для точного raycast Y-snapping ровера. Полные 600K вершин не нужны для физики.
 */

import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'

// Каждый DECIMATE_STEP-й треугольник берётся для physics collider.
// 4 = ~25% исходных треугольников (~300K → ~75K), достаточно для точного raycast.
const DECIMATE_STEP = 4

export class PhysicsWorld {
  constructor() {
    this._world           = null
    this._terrainCollider = null
    this._rigidBody       = null
    this._ready           = false
    // Переиспользуемый Ray для getHeightAt (вместо new каждый кадр)
    this._ray = null
  }

  async init() {
    await RAPIER.init()
    this._world = new RAPIER.World({ x: 0, y: -1.62, z: 0 })
    this._ray = new RAPIER.Ray({ x: 0, y: 10_000, z: 0 }, { x: 0, y: -1, z: 0 })
    this._ready = true
    console.log('[PhysicsWorld] Rapier3D инициализирован')
  }

  get isReady() { return this._ready }

  /**
   * Строит статический trimesh-коллайдер из THREE.Mesh (рельеф).
   * Берёт каждый DECIMATE_STEP-й треугольник для уменьшения нагрузки.
   */
  buildTerrainCollider(terrainRoot) {
    if (!this._ready) {
      console.warn('[PhysicsWorld] Rapier не готов')
      return
    }
    if (this._terrainCollider) {
      this._world.removeCollider(this._terrainCollider, false)
      this._terrainCollider = null
    }
    if (this._rigidBody) {
      this._world.removeRigidBody(this._rigidBody)
      this._rigidBody = null
    }

    terrainRoot.updateMatrixWorld(true)
    const v = new THREE.Vector3()

    // Сначала считаем сколько треугольников возьмём, чтобы выделить типизированные массивы сразу
    let totalTriangles = 0
    terrainRoot.traverse((child) => {
      if (!child.isMesh || !child.geometry?.attributes.position) return
      const geo = child.geometry
      const triCount = geo.index
        ? Math.floor(geo.index.count / 3)
        : Math.floor(geo.attributes.position.count / 3)
      totalTriangles += Math.ceil(triCount / DECIMATE_STEP)
    })

    if (totalTriangles === 0) {
      console.warn('[PhysicsWorld] Рельеф пуст')
      return
    }

    // Выделяем типизированные массивы сразу (избегаем push в обычный Array)
    const verts   = new Float32Array(totalTriangles * 9)   // 3 вершины × 3 компонента
    const indices = new Uint32Array(totalTriangles * 3)
    let vIdx = 0  // текущий индекс вершины
    let iIdx = 0  // текущий индекс индекса

    terrainRoot.traverse((child) => {
      if (!child.isMesh || !child.geometry?.attributes.position) return
      const geo = child.geometry
      const posAttr  = geo.attributes.position
      const indexAttr = geo.index
      const wm = child.matrixWorld
      const triCount = indexAttr
        ? Math.floor(indexAttr.count / 3)
        : Math.floor(posAttr.count / 3)

      for (let t = 0; t < triCount; t += DECIMATE_STEP) {
        // Три индекса вершин текущего треугольника
        for (let j = 0; j < 3; j++) {
          const vi = indexAttr
            ? indexAttr.getX(t * 3 + j)
            : t * 3 + j
          v.set(posAttr.getX(vi), posAttr.getY(vi), posAttr.getZ(vi))
          v.applyMatrix4(wm)

          const vOff = vIdx * 3
          verts[vOff]     = v.x
          verts[vOff + 1] = v.y
          verts[vOff + 2] = v.z

          indices[iIdx] = vIdx
          vIdx++
          iIdx++
        }
      }
    })

    // Обрезаем до фактического размера (если totalTriangles было переоценено)
    const usedVerts   = verts.subarray(0, vIdx * 3)
    const usedIndices = indices.subarray(0, iIdx)

    const desc = RAPIER.ColliderDesc.trimesh(usedVerts, usedIndices)
      .setFriction(0.8)
      .setRestitution(0.0)

    this._rigidBody = this._world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    this._terrainCollider = this._world.createCollider(desc, this._rigidBody)

    console.log(
      `[PhysicsWorld] Terrain collider: ${vIdx} вершин, ${iIdx / 3} треугольников` +
      ` (${DECIMATE_STEP}× decimation из ~${totalTriangles * DECIMATE_STEP})`
    )
  }

  getHeightAt(x, z) {
    if (!this._ready || !this._terrainCollider || !this._ray) return null

    // Обновляем переиспользуемый ray (без new)
    this._ray.origin.x = x
    this._ray.origin.y = 10_000
    this._ray.origin.z = z

    const hit = this._world.castRay(
      this._ray,
      20_000,
      true,
      undefined,
      undefined,
      this._terrainCollider
    )

    if (hit === null) return null
    return this._ray.origin.y + this._ray.dir.y * hit.timeOfImpact
  }

  dispose() {
    if (this._world) {
      this._world.free()
      this._world = null
    }
    this._terrainCollider = null
    this._rigidBody = null
    this._ray = null
    this._ready = false
  }
}
