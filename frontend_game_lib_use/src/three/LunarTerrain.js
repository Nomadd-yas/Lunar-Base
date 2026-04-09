import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { disposeObject3D } from './disposeUtils.js'
import { MOON_RADIUS, MOON_CENTER_Y, SCENE_UNIT_M, EARTH_AZIMUTH, EARTH_ELEVATION, EARTH_ANGULAR_DIAMETER } from './MoonConfig.js'

// Высокодетальный рельеф: LROC NAC DTM с разрешением 4м/пкс, меш в метрах. SCENE_UNIT_M = 1 → scale = 1.0.
const HIRES_SCALE = 1 / SCENE_UNIT_M  // = 1.0 (1 единица сцены = 1 метр)

// Переиспользуемые Vector3 для getHeightAt (избегаем аллокаций каждый кадр)
const _queryVec   = new THREE.Vector3()
const _surfaceVec = new THREE.Vector3()

export class LunarTerrain {
  constructor(parent, scene) {
    this.parent = parent   // groundGroup (для меша рельефа)
    this.scene  = scene    // реальная сцена (для звёзд)
    this.mesh = null        // низкодетальный рельеф (для орбитального контекста + изгиба сферы)
    this.hiresMesh = null   // высокодетальный рельеф LROC NAC DTM (для вида с земли + рейкастинга)
  }

  /** Загрузить рельеф. Возвращает Promise, который разрешается когда высокодетальный рельеф готов.
   *  Все базовые объекты ДОЛЖНЫ ждать этого перед размещением. */
  init() {
    this._addStars()
    this._addEarth()

    const loader = new GLTFLoader()

    // Низкодетальный рельеф (орбитальный контекст, изначально скрыт)
    loader.load(
      '/models/tranquillity_base.glb',
      (gltf) => {
        const terrain = gltf.scene
        terrain.scale.setScalar(0.2)
        terrain.traverse((child) => {
          if (child.isMesh) { child.receiveShadow = true; child.castShadow = false }
        })
        this.parent.add(terrain)
        this.mesh = terrain
        terrain.visible = false
      },
      undefined,
      (err) => console.error('[LunarTerrain] lo-res load error:', err)
    )

    // Высокодетальный рельеф — ЭТО эталон для размещения объектов
    return new Promise((resolve) => {
      loader.load(
        '/models/tranquillity_base_hires.glb',
        (gltf) => {
          const hires = gltf.scene
          hires.scale.setScalar(HIRES_SCALE)
          hires.traverse((child) => {
            if (child.isMesh) {
              child.receiveShadow = true
              child.castShadow = false
              child.frustumCulled = false
            }
          })
          this.parent.add(hires)
          this.hiresMesh = hires
          console.log('[LunarTerrain] Высокодетальный рельеф готов — объекты можно размещать')
          resolve()
        },
        undefined,
        () => {
          console.warn('[LunarTerrain] Высокодетальный рельеф не найден, переключаемся на низкодетальный')
          resolve()  // разрешаем в любом случае, чтобы инициализация продолжилась
        }
      )
    })
  }

  /** Удалить всю геометрию/материалы рельефа и убрать из сцены. */
  disposeAll() {
    for (const mesh of [this.hiresMesh, this.mesh]) {
      if (!mesh) continue
      disposeObject3D(mesh)
      this.parent.remove(mesh)
    }
    this.hiresMesh = null
    this.mesh = null
    this._cachedTerrainMesh = null
    this._cachedInvWorld = null
  }

  setVisible(v) {
    if (this.mesh) this.mesh.visible = v
    if (this.hiresMesh) this.hiresMesh.visible = v
  }

  /** Переключить LOD рельефа: режим земли — только высокодетальный, орбита — только низкодетальный. */
  setGroundMode(isGround) {
    if (this.mesh) this.mesh.visible = !isGround       // низкодетальный: только орбита
    if (this.hiresMesh) this.hiresMesh.visible = isGround  // высокодетальный: только земля
  }

  /** Вернуть Y поверхности рельефа в точке (x, z) в локальных координатах groundGroup.
   *  Читает геометрию напрямую — без рейкаста, без проблем с видимостью.
   *  radiusM: радиус поиска в метрах. Возвращает MAX Y в пределах радиуса (чтобы модули
   *  стояли на наивысшей ближайшей точке, никогда внутри кратеров).
   *  Передайте radiusM=0 (по умолчанию) для режима ближайшей вершины (быстро, для ровера). */
  getHeightAt(x, z, radiusM = 0) {
    const target = this.hiresMesh || this.mesh
    if (!target) return null

    // Кэшируем ссылку на меш и трансформацию
    if (!this._cachedTerrainMesh) {
      target.traverse((c) => { if (c.isMesh && !this._cachedTerrainMesh) this._cachedTerrainMesh = c })
      if (!this._cachedTerrainMesh) return null
      // Предварительно вычисляем обратную мировую матрицу
      this._cachedTerrainMesh.updateMatrixWorld(true)
      this._cachedInvWorld = this._cachedTerrainMesh.matrixWorld.clone().invert()
    }

    const mesh = this._cachedTerrainMesh

    // Преобразуем (x, z) из локальных координат groundGroup → локальные координаты меша
    // Примечание: локальное пространство меша в метрах (геометрия в метрах, масштабирована на 1/1159)
    _queryVec.set(x, 0, z)
    this.parent.localToWorld(_queryVec)
    const queryLocal = _queryVec.applyMatrix4(this._cachedInvWorld)

    const pos = mesh.geometry.attributes.position
    let bestY    = null
    let bestDist = Infinity

    if (radiusM > 0) {
      // Режим максимума в радиусе: вернуть наибольший Y в пределах radiusM метров.
      // Вершины в метрах в локальном пространстве, поэтому сравниваем напрямую.
      const r2 = radiusM * radiusM
      for (let i = 0; i < pos.count; i += 2) {
        const dx = pos.getX(i) - queryLocal.x
        const dz = pos.getZ(i) - queryLocal.z
        if (dx * dx + dz * dz <= r2) {
          const y = pos.getY(i)
          if (bestY === null || y > bestY) bestY = y
        }
      }
      // Запасной вариант: ближайшая вершина, если ничего не найдено в радиусе
      if (bestY === null) {
        for (let i = 0; i < pos.count; i += 4) {
          const dx = pos.getX(i) - queryLocal.x
          const dz = pos.getZ(i) - queryLocal.z
          const dist = dx * dx + dz * dz
          if (dist < bestDist) { bestDist = dist; bestY = pos.getY(i) }
        }
      }
    } else {
      // Режим ближайшей вершины (быстро, для привязки ровера каждый кадр)
      for (let i = 0; i < pos.count; i += 8) {
        const dx = pos.getX(i) - queryLocal.x
        const dz = pos.getZ(i) - queryLocal.z
        const dist = dx * dx + dz * dz
        if (dist < bestDist) { bestDist = dist; bestY = pos.getY(i) }
      }
    }

    if (bestY === null) return null

    // Преобразуем Y обратно: локальные меша → мировые → локальные groundGroup
    _surfaceVec.set(queryLocal.x, bestY, queryLocal.z)
    _surfaceVec.applyMatrix4(mesh.matrixWorld)
    this.parent.worldToLocal(_surfaceVec)

    return _surfaceVec.y
  }

  /**
   * Изогнуть плоские вершины рельефа на сферу Луны.
   * Каждая вершина перепроецируется радиально от центра Луны, так что рельеф
   * следует сферической кривизне, сохраняя местный рельеф (кратеры, хребты).
   * Вершины, которые оказались бы ниже поверхности сферы, фиксируются на ней.
   */
  _bendToSphere(terrainRoot) {
    const R = MOON_RADIUS
    const cY = MOON_CENTER_Y
    // Вызывается до добавления рельефа в groundGroup, поэтому matrixWorld = только масштаб
    terrainRoot.updateMatrixWorld(true)

    const vertex = new THREE.Vector3()

    terrainRoot.traverse((child) => {
      if (!child.isMesh) return

      const pos = child.geometry.attributes.position
      const wm = child.matrixWorld
      const inv = wm.clone().invert()

      for (let i = 0; i < pos.count; i++) {
        vertex.set(pos.getX(i), pos.getY(i), pos.getZ(i))
        vertex.applyMatrix4(wm)  // локальные → мировые (чистый масштаб, без смещения/наклона)

        // Направление от центра Луны (0, cY, 0) к вершине
        const dx = vertex.x
        const dy = vertex.y - cY
        const dz = vertex.z
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (dist < 1) continue

        // Рельеф = высота вершины над плоской опорной плоскостью Y=0
        const relief = vertex.y
        const newDist = R + relief
        const s = newDist / dist

        vertex.set(dx * s, cY + dy * s, dz * s)
        vertex.applyMatrix4(inv)  // мировые → локальные
        pos.setXYZ(i, vertex.x, vertex.y, vertex.z)
      }

      pos.needsUpdate = true
      child.geometry.computeVertexNormals()
      child.geometry.computeBoundingSphere()
      child.geometry.computeBoundingBox()
    })
  }

  _addStars() {
    const starCount = 4000
    const starPositions = new Float32Array(starCount * 3)
    const starColors = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.random() * Math.PI  // полная сфера (было 0.5 = полусфера)
      const r = 5000
      starPositions[i * 3]     = r * Math.sin(phi) * Math.cos(theta)
      starPositions[i * 3 + 1] = r * Math.cos(phi)
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
      const tint = Math.random()
      starColors[i * 3]     = tint < 0.3 ? 1.0 : tint < 0.6 ? 1.0 : 0.8
      starColors[i * 3 + 1] = tint < 0.3 ? 0.9 : tint < 0.6 ? 1.0 : 0.9
      starColors[i * 3 + 2] = tint < 0.3 ? 0.8 : tint < 0.6 ? 0.9 : 1.0
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3))
    this.scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
      size: 1.8,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
    })))
  }

  /**
   * Добавить Землю в лунное небо.
   * Из Базы Спокойствия (ближняя сторона) Земля висит почти неподвижно над головой
   * из-за приливного захвата (небольшая либрация ±7°).
   * Угловой диаметр ~2° (в 4× больше, чем Луна видна с Земли).
   */
  _addEarth() {
    const r = 4500  // немного внутри звёздной сферы

    // Угловой диаметр Земли → радиус сферы на расстоянии r
    const angRad = EARTH_ANGULAR_DIAMETER * Math.PI / 180
    const earthRadius = r * Math.tan(angRad / 2)  // ~78 единиц

    const earthGeo = new THREE.SphereGeometry(earthRadius, 32, 32)

    // Процедурный голубой мрамор: синий океан + намёки на белые облака
    const earthMat = new THREE.MeshBasicMaterial({ color: 0x4488dd })
    const earth = new THREE.Mesh(earthGeo, earthMat)

    // Позиция на куполе неба по азимуту/высоте от Базы
    const az = EARTH_AZIMUTH * Math.PI / 180
    const el = EARTH_ELEVATION * Math.PI / 180
    earth.position.set(
      r * Math.cos(el) * Math.sin(az),
      r * Math.sin(el),
      r * Math.cos(el) * Math.cos(az),
    )

    this.scene.add(earth)
  }
}
