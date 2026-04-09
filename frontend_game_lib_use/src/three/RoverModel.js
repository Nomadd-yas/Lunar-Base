import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { disposeObject3D } from './disposeUtils.js'
import * as MC from './MoonConfig.js'

const BEACON_HEIGHT = 40
const BEACON_COLOR  = 0x00ffcc

// Скорость движения по waypoint'ам NavMesh (м/с в единицах сцены)
const PATH_SPEED = 5

// Переиспользуемые Vector3 (избегаем new в update())
const _toWp     = new THREE.Vector3()
const _dir      = new THREE.Vector3()
const _worldPos = new THREE.Vector3()
const _localSurf = new THREE.Vector3()
const _fromWorld = new THREE.Vector3()
const _toWorld   = new THREE.Vector3()

export class RoverModel {
  /**
   * @param {THREE.Group} scene     - groundGroup
   * @param {PhysicsWorld} physics  - Rapier (Y snapping), опциональный
   * @param {NavMeshWorld} navMesh  - Recast (pathfinding), опциональный
   */
  constructor(scene, physics = null, navMesh = null) {
    this.scene   = scene
    this.physics = physics
    this.navMesh = navMesh

    this.group      = null
    this.wheelsMesh = null
    this._loaded    = false
    this._beaconTime = 0
    this._beacon     = null
    this._beaconRing = null
    this._beaconLine = null
    this._beaconCone = null

    // Текущая плавная позиция (lerp к targetPos бэкенда)
    this.currentPos = new THREE.Vector3(0, 0, 0)
    this.targetPos  = new THREE.Vector3(0, 0, 0)

    // NavMesh path — массив THREE.Vector3 waypoints
    // Если NavMesh доступен и путь найден, ровер движется по waypoints
    // Если нет — прямолинейно к targetPos (прежнее поведение)
    this._path         = []      // текущий маршрут
    this._pathTarget   = null    // последняя запрошенная цель
    this._waypointIdx  = 0       // текущий waypoint
  }

  init() {
    this.group = new THREE.Group()
    this.group.name = 'rover'
    this.group.userData.moduleId = 'rover'
    this.scene.add(this.group)

    const loader = new GLTFLoader()
    loader.load(
      '/models/lunar_rover_lunokhod.glb',
      (gltf) => {
        const model = gltf.scene
        model.scale.setScalar(MC.ROVER_SCALE)
        model.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true
            child.receiveShadow = true
            child.userData.moduleId = 'rover'
            if (child.name === 'LunarRover_LunarRover_wheels_0') {
              this.wheelsMesh = child
            }
          }
        })
        this.group.add(model)
        this._loaded = true
        this._createBeacon()
      },
      undefined,
      (err) => console.error('[RoverModel] GLB load error:', err)
    )
  }

  _createBeacon() {
    this._beacon = new THREE.Group()

    const linePoints = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, BEACON_HEIGHT - 5, 0),
    ]
    const lineGeo = new THREE.BufferGeometry().setFromPoints(linePoints)
    const lineMat = new THREE.LineDashedMaterial({
      color: BEACON_COLOR, transparent: true, opacity: 0.35,
      dashSize: 4, gapSize: 3,
    })
    this._beaconLine = new THREE.Line(lineGeo, lineMat)
    this._beaconLine.computeLineDistances()
    this._beacon.add(this._beaconLine)

    const coneGeo = new THREE.ConeGeometry(3, 7, 8)
    const coneMat = new THREE.MeshBasicMaterial({ color: BEACON_COLOR, transparent: true, opacity: 0.9 })
    this._beaconCone = new THREE.Mesh(coneGeo, coneMat)
    this._beaconCone.rotation.x = Math.PI
    this._beaconCone.position.y = BEACON_HEIGHT
    this._beacon.add(this._beaconCone)

    const ringGeo = new THREE.RingGeometry(5, 8, 24)
    const ringMat = new THREE.MeshBasicMaterial({
      color: BEACON_COLOR, transparent: true, opacity: 0.5, side: THREE.DoubleSide,
    })
    this._beaconRing = new THREE.Mesh(ringGeo, ringMat)
    this._beaconRing.rotation.x = Math.PI / 2
    this._beaconRing.position.y = BEACON_HEIGHT
    this._beacon.add(this._beaconRing)

    this.group.add(this._beacon)
  }

  dispose() {
    if (!this.group) return
    disposeObject3D(this.group)
    this.scene.remove(this.group)
    this.group      = null
    this.wheelsMesh = null
    this._beacon = this._beaconCone = this._beaconRing = this._beaconLine = null
    this._path   = []
    this._loaded = false
  }

  getMesh() { return this.group }

  /** Публичный доступ к текущему NavMesh-пути (массив THREE.Vector3 в локальных координатах) */
  get path() { return this._path }

  /**
   * Запросить новый NavMesh-маршрут к целевой точке бэкенда.
   * Вызывается когда бэкенд сообщает новую target позицию.
   * Координаты — локальные groundGroup (x, z).
   */
  _requestPath(tx, tz) {
    if (!this.navMesh?.isReady) return

    _fromWorld.set(this.currentPos.x, this.currentPos.y, this.currentPos.z)
    this.scene.localToWorld(_fromWorld)
    _toWorld.set(tx, 0, tz)
    this.scene.localToWorld(_toWorld)

    const path = this.navMesh.findPath(_fromWorld, _toWorld)
    if (path && path.length > 1) {
      // Конвертируем world → local groundGroup
      this._path = path.map(p => {
        const local = p.clone()
        this.scene.worldToLocal(local)
        return local
      })
      this._waypointIdx = 1  // 0 — это текущая позиция
    } else {
      this._path = []
    }
  }

  update(roverState, delta) {
    if (!roverState || !this.group || !this._loaded) return

    const [tx, tz] = roverState.position
    this.targetPos.set(tx, 0, tz)

    // Первый кадр: телепортируем к позиции бэкенда (без lerp от 0,0,0)
    if (!this._initialized) {
      this._initialized = true
      this.currentPos.set(tx, 0, tz)
    }

    // Если цель изменилась и NavMesh готов — строим новый маршрут
    const targetChanged = !this._pathTarget ||
      Math.abs(this._pathTarget.x - tx) > 0.5 ||
      Math.abs(this._pathTarget.z - tz) > 0.5
    if (targetChanged && this.navMesh?.isReady &&
        (roverState.state === 'moving' || roverState.state === 'returning')) {
      if (!this._pathTarget) this._pathTarget = new THREE.Vector3()
      this._pathTarget.set(tx, 0, tz)
      this._requestPath(tx, tz)
    }

    // ── Движение по NavMesh-пути ─────────────────────────────────────────
    let moveDir = null
    if (this._path.length > 0 && this._waypointIdx < this._path.length) {
      const wp = this._path[this._waypointIdx]
      _toWp.set(wp.x - this.currentPos.x, 0, wp.z - this.currentPos.z)
      const dist = _toWp.length()

      if (dist < 1.5) {
        this._waypointIdx++
      } else {
        const step = Math.min(PATH_SPEED * delta, dist)
        _toWp.normalize().multiplyScalar(step)
        this.currentPos.x += _toWp.x
        this.currentPos.z += _toWp.z
        moveDir = _toWp
      }
    } else {
      // Fallback: прямолинейное движение (NavMesh ещё не готов или путь не найден)
      this.currentPos.lerp(this.targetPos, Math.min(1, delta * 5))
      _dir.subVectors(this.targetPos, this.currentPos)
      if (_dir.length() > 0.1) moveDir = _dir
    }

    const x = this.currentPos.x
    const z = this.currentPos.z

    // ── Terrain Y snapping (Rapier) ───────────────────────────────────────
    let y = this.group.position.y
    if (this.physics?.isReady) {
      _worldPos.set(x, 0, z)
      this.scene.localToWorld(_worldPos)
      const rapierY = this.physics.getHeightAt(_worldPos.x, _worldPos.z)
      if (rapierY !== null) {
        _localSurf.set(_worldPos.x, rapierY, _worldPos.z)
        this.scene.worldToLocal(_localSurf)
        y = _localSurf.y
      }
    } else if (!this._initialized || this.group.position.y < -900) {
      // Physics ещё не готов — ставим на уровень airlock (≈8м)
      y = 8.0
    }

    this.group.position.set(x, y, z)

    // ── Поворот и колёса ─────────────────────────────────────────────────
    if (moveDir && moveDir.length() > 0.0001) {
      this.group.rotation.y = Math.atan2(moveDir.x, moveDir.z)
    }
    if (this.wheelsMesh && (roverState.state === 'moving' || roverState.state === 'returning')) {
      this.wheelsMesh.rotation.x += delta * 3
    }

    // ── Анимация маяка ────────────────────────────────────────────────────
    if (this._beacon) {
      this._beaconTime += delta
      const t = this._beaconTime
      const docked = roverState.state === 'docked'
      const pulse  = 0.5 + Math.sin(t * 3.5) * 0.5
      const base   = docked ? 1.0 : 0.35

      if (this._beaconCone) this._beaconCone.material.opacity = base * (0.6 + pulse * 0.4)
      if (this._beaconRing) {
        this._beaconRing.material.opacity = base * (0.3 + pulse * 0.4)
        const s = 0.85 + Math.sin(t * 2.0) * 0.15
        this._beaconRing.scale.set(s, s, 1)
      }
      if (this._beaconLine) this._beaconLine.material.opacity = base * 0.35
    }
  }
}
