import * as THREE from 'three'
import CameraControls    from 'camera-controls'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass }     from 'three/addons/postprocessing/RenderPass.js'
import { OutlinePass }    from 'three/addons/postprocessing/OutlinePass.js'
import { OutputPass }     from 'three/addons/postprocessing/OutputPass.js'
import { LunarTerrain }       from './LunarTerrain.js'
import { BaseModules }        from './BaseModules.js'
import { RoverModel }         from './RoverModel.js'
import { ParticleSystem }     from './ParticleSystem.js'
import { RadiationOverlay }   from './RadiationOverlay.js'
import { Lighting }           from './Lighting.js'
import { SelectionHighlight } from './SelectionHighlight.js'
import { RoverTrajectory }    from './RoverTrajectory.js'
import { ModuleZones }        from './ModuleZones.js'
import { ShipModel }          from './ShipModel.js'
import { GLTFLoader }          from 'three/addons/loaders/GLTFLoader.js'
import { disposeObject3D }     from './disposeUtils.js'
import * as MC                from './MoonConfig.js'
import { Satellite }          from './Satellite.js'
import { OrbitPath }          from './OrbitPath.js'
import { ISLLink }            from './ISLLink.js'
import { LayoutEditor }       from './LayoutEditor.js'
import { PhysicsWorld }       from './PhysicsWorld.js'
import { NavMeshWorld }       from './NavMeshWorld.js'

// Устанавливаем CameraControls с THREE один раз — обязательный шаг перед созданием экземпляра
CameraControls.install({ THREE: THREE })

// Акцентные цвета каждого модуля (соответствуют палитре HUD)
const MODULE_COLORS = {
  habitat: '#00ff88',
  lab:     '#44aaff',
  energy:  '#ffaa00',
  airlock: '#ff4488',
  storage: '#aa88ff',
  rover:   '#00ffcc',
  ship:    '#00ddee',
  pad:     '#ffee44',
}

// Продолжительность плавного перехода камеры (секунды)
const CAM_TRANSITION_SECS = 2.5

export class SceneManager {
  constructor(canvas) {
    this.canvas  = canvas
    this.scene   = new THREE.Scene()
    this.scene.background = new THREE.Color(0x00000a)

    const aspect = canvas.clientWidth / canvas.clientHeight
    this.camera   = new THREE.PerspectiveCamera(60, aspect, 0.5, 50_000_000)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight)
    this.renderer.shadowMap.enabled  = true
    this.renderer.shadowMap.type     = THREE.BasicShadowMap
    this.renderer.toneMapping        = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.8

    // ── camera-controls в RTS-стиле ──────────────────────────────────────
    // ЛКМ drag = pan (truck), ПКМ drag = вращение, колесо = зум (dolly)
    this.controls = new CameraControls(this.camera, canvas)
    this.controls.smoothTime            = 0.25   // плавность (сек)
    this.controls.draggingSmoothTime    = 0.12
    this.controls.maxPolarAngle         = Math.PI / 2.2   // не ниже горизонта
    this.controls.minPolarAngle         = 0.15             // не строго сверху
    this.controls.minDistance           = 20
    this.controls.maxDistance           = 800
    this.controls.dollySpeed            = 0.5              // зум не слишком резкий
    this.controls.truckSpeed            = 1.5              // скорость панорамирования

    // RTS-маппинг: ЛКМ = pan, ПКМ = orbit
    this.controls.mouseButtons.left     = CameraControls.ACTION.TRUCK
    this.controls.mouseButtons.right    = CameraControls.ACTION.ROTATE
    this.controls.mouseButtons.middle   = CameraControls.ACTION.DOLLY

    // Touch: 1 палец = pan, 2 = dolly+rotate
    this.controls.touches.one           = CameraControls.ACTION.TOUCH_TRUCK
    this.controls.touches.two           = CameraControls.ACTION.TOUCH_DOLLY_ROTATE
    this.controls.touches.three         = CameraControls.ACTION.TOUCH_TRUCK

    this.clock     = new THREE.Clock()
    this.raycaster = new THREE.Raycaster()
    this._mouse    = new THREE.Vector2()

    // WASD/стрелки
    this._keyScrollSpeed = 200  // м/сек
    this._keysDown = new Set()
    this._onKeyDown = (e) => this._keysDown.add(e.code)
    this._onKeyUp   = (e) => this._keysDown.delete(e.code)
    window.addEventListener('keydown', this._onKeyDown)
    window.addEventListener('keyup', this._onKeyUp)

    // Группа уровня земли: рельеф + объекты базы
    this.groundGroup = new THREE.Group()
    this.groundGroup.position.y = MC.TERRAIN_Y_OFFSET
    this.groundGroup.rotation.x = MC.TERRAIN_TILT[0] * Math.PI / 180
    this.groundGroup.rotation.z = MC.TERRAIN_TILT[1] * Math.PI / 180
    this.scene.add(this.groundGroup)

    // PhysicsWorld (Rapier) — точный raycast Y по поверхности рельефа
    this.physics = new PhysicsWorld()
    // NavMeshWorld (Recast) — pathfinding ровера вокруг препятствий
    this.navMesh = new NavMeshWorld()

    this.terrain          = new LunarTerrain(this.groundGroup, this.scene)
    this.modules          = new BaseModules(this.groundGroup)
    this.rover            = new RoverModel(this.groundGroup, this.physics, this.navMesh)
    this.particles        = new ParticleSystem(this.groundGroup)
    this.radiationOverlay = new RadiationOverlay(this.groundGroup)
    this.lighting         = new Lighting(this.scene)
    this.selectionHighlight = new SelectionHighlight(this.groundGroup)
    this.roverTrajectory  = new RoverTrajectory(this.groundGroup)
    this.moduleZones      = new ModuleZones(this.groundGroup)
    this.ship             = new ShipModel(this.groundGroup)

    // Постобработка (строится в init())
    this.composer      = null
    this.idleOutline   = null
    this.activeOutline = null

    // Состояние взаимодействия
    this._selectedId = null
    this._hoveredId  = null

    this.clickableObjects = []
    this.frameCount = 0
    this.fpsTime    = 0
    this.currentFps = 0

    /** Callback прогресса загрузки: (status, text) */
    this.onLoadingProgress = null

    // Орбитальная система
    this.satellites = []
    this.orbitPaths = []
    this.islLinks   = []

    // Режим камеры: 'ground' | 'orbital'
    this._viewMode = 'ground'

    // Жизненный цикл ресурсов
    this._groundGeneration = 0
    this._groundDisposed   = false
    this._moonModel        = null
    this._moonLoading      = false

    // Сохранённые позиции камеры для каждого режима
    // (camera-controls не хранит историю — храним сами)
    const surfY = MC.TERRAIN_Y_OFFSET
    // RTS-камера: над базой (~150м), под углом ~50°, смотрит на центр модулей
    this._groundCam  = {
      pos:    new THREE.Vector3(-200, surfY + 150, 180),
      target: new THREE.Vector3(-200, surfY,       -30),
    }
    this._orbitalCam = {
      pos:    new THREE.Vector3(0, 2_897_500, 2_318_000),
      target: new THREE.Vector3(0,  -579_500, 0),
    }
  }

  init() {
    const surfY = MC.TERRAIN_Y_OFFSET

    // camera-controls: setLookAt(camPos, lookAt, enableTransition)
    // false = мгновенно (без анимации) при старте
    this.controls.setLookAt(
      -200, surfY + 150, 180,
      -200, surfY,       -30,
      false,
    )

    this._loadGroundObjects()
    this.radiationOverlay.init()
    this.lighting.init()
    this._initOrbitalSystem()

    // ── EffectComposer ─────────────────────────────────────────────────
    const sz = new THREE.Vector2(this.canvas.clientWidth, this.canvas.clientHeight)
    this.composer = new EffectComposer(this.renderer)
    this.composer.addPass(new RenderPass(this.scene, this.camera))

    this.idleOutline = new OutlinePass(sz, this.scene, this.camera)
    this.idleOutline.edgeStrength  = 1.5
    this.idleOutline.edgeGlow      = 0.0
    this.idleOutline.edgeThickness = 1.0
    this.idleOutline.pulsePeriod   = 3.5
    this.idleOutline.visibleEdgeColor.set('#00ff88')
    this.idleOutline.hiddenEdgeColor.set('#003322')
    this.idleOutline.selectedObjects = []
    this.composer.addPass(this.idleOutline)

    this.activeOutline = new OutlinePass(sz, this.scene, this.camera)
    this.activeOutline.edgeStrength  = 4
    this.activeOutline.edgeGlow      = 0.5
    this.activeOutline.edgeThickness = 2
    this.activeOutline.pulsePeriod   = 0
    this.activeOutline.visibleEdgeColor.set('#00ff88')
    this.activeOutline.hiddenEdgeColor.set('#006644')
    this.activeOutline.selectedObjects = []
    this.composer.addPass(this.activeOutline)

    this.composer.addPass(new OutputPass())

    if (typeof __THREE_DEVTOOLS__ !== 'undefined') {
      __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent('observe', { detail: this.renderer }))
      __THREE_DEVTOOLS__.dispatchEvent(new CustomEvent('observe', { detail: this.scene   }))
    }
    window.__three_scene__    = this.scene
    window.__three_renderer__ = this.renderer
    window.__three_camera__   = this.camera
    window.__three_controls__ = this.controls
    window.__sceneManager     = this

    this.layoutEditor = new LayoutEditor(
      this.scene, this.camera, this.canvas, this.controls,
      this.modules, this.terrain, this.groundGroup,
    )
    this.scene.add(this.layoutEditor._tc.getHelper())
    console.log('[SceneManager] Нажмите E для включения редактора компоновки')
  }

  /** Вызывается ПОСЛЕ загрузки рельефа. */
  _initBaseObjects() {
    console.log('[SceneManager] Рельеф готов — инициализация базовых объектов')

    this.modules.init()
    this.rover.init()
    this.particles.init()
    this.roverTrajectory.init()
    this.moduleZones.init()
    this.ship.init()

    this.modules.onModuleLoaded = (moduleId) => {
      const mesh = this.modules.getMeshByModuleId(moduleId)
      if (mesh) {
        this._snapToTerrain(mesh, true)
        if (!this.clickableObjects.includes(mesh)) this.clickableObjects.push(mesh)
      }
      this._applyOutline()
    }

    this.ship.onLoaded = (id) => {
      const mesh = this.ship.getMeshById(id)
      if (mesh && !this.clickableObjects.includes(mesh)) this.clickableObjects.push(mesh)
      this._snapToTerrain(mesh, true)
      this._applyOutline()
    }
  }

  // ── Главный цикл ──────────────────────────────────────────────────────────
  update(stationState) {
    // camera-controls.update() ТРЕБУЕТ delta — это принципиальное отличие от OrbitControls.
    // Возвращает true если камера изменилась (можно использовать для рендера по требованию,
    // но мы рендерим каждый кадр ради частиц/анимаций).
    const delta = this.clock.getDelta()

    // ── RTS камера: WASD + edge-scroll ────────────────────────────────
    if (this.viewMode !== 'orbital') {
      this._updateRTSCamera(delta)
    }

    this.controls.update(delta)

    if (stationState) {
      this.rover.update(stationState.rover, delta)
      this._snapToTerrain(this.rover.group)
      this.particles.update(stationState.rover, stationState.dust, delta)
      this.radiationOverlay.update(stationState.radiation)
      this.modules.update(stationState)
      this.roverTrajectory.update(stationState.rover, this.rover?.path)
      this.moduleZones.update()
    }

    this.ship.update(delta)
    this.lighting.update(delta, stationState?.eclss?.solar_factor)
    this._updateOrbital(delta)
    this.selectionHighlight.update(delta)
    this.composer.render()

    this.frameCount++
    this.fpsTime += delta
    if (this.fpsTime >= 1) {
      this.currentFps = this.frameCount
      this.frameCount = 0
      this.fpsTime    = 0
    }
  }

  /** RTS-стиль: WASD/стрелки двигают камеру по горизонтали */
  _updateRTSCamera(delta) {
    let dx = 0, dz = 0
    const keys = this._keysDown
    const speed = this._keyScrollSpeed * delta

    if (keys.has('KeyW') || keys.has('ArrowUp'))    dz -= speed
    if (keys.has('KeyS') || keys.has('ArrowDown'))  dz += speed
    if (keys.has('KeyA') || keys.has('ArrowLeft'))  dx -= speed
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += speed

    if (dx === 0 && dz === 0) return
    this.controls.truck(dx, dz, false)
  }

  // ── API подсветки ──────────────────────────────────────────────────────────
  setHighlight(moduleId) {
    this._selectedId = moduleId
    this._applyOutline()
    this.selectionHighlight.setSelection(moduleId)
  }

  clearHighlight() {
    this._selectedId = null
    this._applyOutline()
    this.selectionHighlight.clearSelection()
  }

  setHover(moduleId) {
    this._hoveredId = moduleId
    if (!this._selectedId) this._applyOutline()
  }

  clearHover() {
    this._hoveredId = null
    if (!this._selectedId) this._applyOutline()
  }

  _applyOutline() {
    const activeId   = this._selectedId ?? this._hoveredId
    const isSelected = !!this._selectedId

    if (activeId) {
      const obj = this._objById(activeId)
      this.activeOutline.selectedObjects = obj ? [obj] : []
      this.activeOutline.visibleEdgeColor.set(MODULE_COLORS[activeId] ?? '#00ff88')

      if (isSelected) {
        this.activeOutline.edgeStrength  = 6
        this.activeOutline.edgeGlow      = 1.2
        this.activeOutline.edgeThickness = 3
        this.activeOutline.pulsePeriod   = 2.5
      } else {
        this.activeOutline.edgeStrength  = 3.5
        this.activeOutline.edgeGlow      = 0.4
        this.activeOutline.edgeThickness = 1.5
        this.activeOutline.pulsePeriod   = 0
      }

      const activeObj = obj
      this.idleOutline.selectedObjects = this._allOutlineObjects().filter(o => o !== activeObj)
    } else {
      this.activeOutline.selectedObjects = []
      this.idleOutline.selectedObjects   = this._allOutlineObjects()
    }
  }

  _objById(moduleId) {
    if (moduleId === 'rover') return this.rover.getMesh()
    if (moduleId === 'ship' || moduleId === 'pad') return this.ship.getMeshById(moduleId)
    return this.modules.getMeshByModuleId(moduleId) ?? null
  }

  _allOutlineObjects() {
    const moduleObjs = Object.values(this.modules.meshByModule)
    return [...moduleObjs, this.rover.getMesh(), ...this.ship.getAllMeshes()].filter(Boolean)
  }

  getDockingInfo() { return this.ship.getDockingInfo() }
  getRenderInfo()  { return this.renderer.info.render }

  /** Полная GPU-статистика для диагностики утечек */
  getMemoryInfo() {
    const mem = this.renderer.info.memory
    const rnd = this.renderer.info.render
    return {
      geometries: mem.geometries,
      textures: mem.textures,
      calls: rnd.calls,
      triangles: rnd.triangles,
      points: rnd.points,
      lines: rnd.lines,
    }
  }

  // ── Рейкастинг ─────────────────────────────────────────────────────────────
  raycast(event) {
    const rect  = this.canvas.getBoundingClientRect()
    this._mouse.set(
      ((event.clientX - rect.left) / rect.width)  * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    )
    this.raycaster.setFromCamera(this._mouse, this.camera)
    const hits = this.raycaster.intersectObjects(this.clickableObjects, true)
    if (hits.length > 0) {
      let obj = hits[0].object
      while (obj && !obj.userData.moduleId) obj = obj.parent
      return obj?.userData?.moduleId ?? null
    }
    return null
  }

  raycastTerrain(event) {
    const rect  = this.canvas.getBoundingClientRect()
    this._mouse.set(
      ((event.clientX - rect.left) / rect.width)  * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    )
    this.raycaster.setFromCamera(this._mouse, this.camera)
    const meshes = []
    if (this.terrain.hiresMesh) meshes.push(this.terrain.hiresMesh)
    else if (this.terrain.mesh) meshes.push(this.terrain.mesh)
    if (meshes.length === 0) return null
    const hits = this.raycaster.intersectObjects(meshes, true)
    if (hits.length === 0) return null
    this.groundGroup.worldToLocal(hits[0].point)
    return [hits[0].point.x, hits[0].point.z]
  }

  // ── Орбитальная система ────────────────────────────────────────────────────
  _initOrbitalSystem() {
    this._moonGroup = new THREE.Group()
    this._moonGroup.position.set(MC.TB_POSITION_OFFSET[0], MC.MOON_CENTER_Y, MC.TB_POSITION_OFFSET[1])

    const rotAxis = new THREE.Vector3(...MC.TB_ROTATION_AXIS)
    const qTB = new THREE.Quaternion().setFromAxisAngle(rotAxis, MC.TB_ROTATION_ANGLE)
    const qAz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), MC.TB_AZIMUTH_OFFSET)
    this._moonGroup.quaternion.multiplyQuaternions(qAz, qTB)
    this.scene.add(this._moonGroup)

    this._moonGroup.updateMatrixWorld(true)
    const _worldBase  = new THREE.Vector3(0, 0, 0)
    const _localBase  = this._moonGroup.worldToLocal(_worldBase)
    const _surfaceDir = _localBase.clone().normalize()

    const _beaconPos = _surfaceDir.clone().multiplyScalar(MC.MOON_RADIUS)
    const _ringPos   = _surfaceDir.clone().multiplyScalar(MC.MOON_RADIUS + 1159)
    const _labelPos  = _surfaceDir.clone().multiplyScalar(MC.MOON_RADIUS + 28_975)
    const _ringQuat  = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1), _surfaceDir
    )

    window.__moonAzimuth = (deg) => {
      const q1 = new THREE.Quaternion().setFromAxisAngle(rotAxis, MC.TB_ROTATION_ANGLE)
      const q2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), deg * Math.PI / 180)
      this._moonGroup.quaternion.multiplyQuaternions(q2, q1)
    }
    window.__moonOffset = (x, z) => this._moonGroup.position.set(x, MC.MOON_CENTER_Y, z)
    window.__terrainY   = (y)    => { this.groundGroup.position.y = y }
    window.__terrainTilt = (xDeg, zDeg) => {
      this.groundGroup.rotation.x = xDeg * Math.PI / 180
      this.groundGroup.rotation.z = zDeg * Math.PI / 180
    }

    const beaconGeo = new THREE.SphereGeometry(6954, 16, 12)
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0x00ff88 })
    this._baseBeacon = new THREE.Mesh(beaconGeo, beaconMat)
    this._baseBeacon.position.copy(_beaconPos)
    this._baseBeacon.visible = false
    this._moonGroup.add(this._baseBeacon)

    const ringGeo = new THREE.RingGeometry(9272, 16226, 32)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, side: THREE.DoubleSide, transparent: true, opacity: 0.5 })
    this._beaconRing = new THREE.Mesh(ringGeo, ringMat)
    this._beaconRing.position.copy(_ringPos)
    this._beaconRing.quaternion.copy(_ringQuat)
    this._beaconRing.visible = false
    this._moonGroup.add(this._beaconRing)

    const labelCanvas = document.createElement('canvas')
    labelCanvas.width = 256; labelCanvas.height = 32
    const ctx = labelCanvas.getContext('2d')
    ctx.fillStyle = '#00ff88'
    ctx.font = 'bold 22px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('TRANQUILLITY BASE', 128, 24)
    const labelMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(labelCanvas), transparent: true })
    this._beaconLabel = new THREE.Sprite(labelMat)
    this._beaconLabel.position.copy(_labelPos)
    this._beaconLabel.scale.set(92_720, 11_590, 1)
    this._beaconLabel.visible = false
    this._moonGroup.add(this._beaconLabel)

    const SAT_DEFS = [
      { id: 'sat-relay',  altitude:  92_720, eccentricity: 0.02, inclination: 1.50, raan: 0,                phase: 0,            color: 0x44aaff },
      { id: 'sat-survey', altitude: 139_080, eccentricity: 0.05, inclination: 1.40, raan: Math.PI / 3,     phase: Math.PI * 0.7, color: 0xff8844 },
      { id: 'sat-comm',   altitude: 115_900, eccentricity: 0.03, inclination: 1.52, raan: 2 * Math.PI / 3, phase: Math.PI * 1.3, color: 0x88ff44 },
    ]
    for (const def of SAT_DEFS) {
      this.satellites.push(new Satellite(this.scene, def))
      this.orbitPaths.push(new OrbitPath(this.scene, def))
    }
    if (this.satellites.length >= 3) {
      this.islLinks.push(new ISLLink(this.scene, this.satellites[0], this.satellites[1], { id: 'relay-survey' }))
      this.islLinks.push(new ISLLink(this.scene, this.satellites[0], this.satellites[2], { id: 'relay-comm' }))
      this.islLinks.push(new ISLLink(this.scene, this.satellites[1], this.satellites[2], { id: 'survey-comm' }))
    }
    this._setOrbitalVisibility(false)
  }

  _setOrbitalVisibility(orbital) {
    this.groundGroup.visible = !orbital
    if (orbital) {
      this._disposeGroundObjects()
      this._loadMoon()
    } else {
      this._disposeMoon()
      if (this._groundDisposed) this._loadGroundObjects()
    }
    if (this._moonGroup)    this._moonGroup.visible    = orbital
    if (this._baseBeacon)   this._baseBeacon.visible   = orbital
    if (this._beaconRing)   this._beaconRing.visible   = orbital
    if (this._beaconLabel)  this._beaconLabel.visible  = orbital
  }

  // ── Жизненный цикл ресурсов ───────────────────────────────────────────────
  _loadGroundObjects() {
    const gen = ++this._groundGeneration
    this._groundDisposed = false
    this.onLoadingProgress?.('terrain', null)
    this.terrain.init().then(() => {
      if (gen !== this._groundGeneration) return
      this.onLoadingProgress?.('modules', null)
      this._initBaseObjects()
      this._initPhysics()
    })
  }

  async _initPhysics() {
    const terrainRoot = this.terrain.hiresMesh || this.terrain.mesh

    this.onLoadingProgress?.('physics', null)
    await Promise.all([
      this.physics.isReady ? Promise.resolve() : this.physics.init(),
      this.navMesh.isReady ? Promise.resolve() : this.navMesh.init(),
    ])

    if (terrainRoot) {
      setTimeout(() => {
        this.physics.buildTerrainCollider(terrainRoot)
        this.onLoadingProgress?.('navmesh', null)
        setTimeout(() => {
          this.navMesh.buildFromMesh(terrainRoot)
          this.onLoadingProgress?.('ready', null)
        }, 200)
      }, 300)
    } else {
      this.onLoadingProgress?.('ready', null)
    }
  }

  _disposeGroundObjects() {
    this._groundGeneration++
    this._groundDisposed = true
    this.terrain.disposeAll()
    this.modules.dispose()
    this.rover.dispose()
    this.ship.dispose()
    this.particles.dispose()
    this.roverTrajectory.dispose()
    this.moduleZones.dispose()
    this.clickableObjects = []
    if (this.idleOutline)   this.idleOutline.selectedObjects   = []
    if (this.activeOutline) this.activeOutline.selectedObjects = []
    this._selectedId = null
    this._hoveredId  = null
  }

  _loadMoon() {
    if (this._moonLoading || this._moonModel) return
    this._moonLoading = true
    new GLTFLoader().load('/models/our_moon.glb', (gltf) => {
      this._moonLoading = false
      if (this._viewMode !== 'orbital') {
        gltf.scene.traverse(child => {
          if (!child.isMesh) return
          child.geometry?.dispose()
          const mats = Array.isArray(child.material) ? child.material : [child.material]
          for (const m of mats) if (m) m.dispose()
        })
        return
      }
      const moonModel = gltf.scene
      moonModel.scale.setScalar(MC.MOON_SCALE)
      this._moonModel = moonModel
      this._moonGroup.add(moonModel)
    }, undefined, () => {
      this._moonLoading = false
      if (this._viewMode !== 'orbital') return
      const fallback = new THREE.Mesh(
        new THREE.SphereGeometry(MC.MOON_RADIUS, 64, 48),
        new THREE.MeshStandardMaterial({ color: 0x888880, roughness: 0.95 })
      )
      this._moonModel = fallback
      this._moonGroup.add(fallback)
    })
  }

  _disposeMoon() {
    if (!this._moonModel) return
    disposeObject3D(this._moonModel)
    this._moonGroup.remove(this._moonModel)
    this._moonModel = null
  }

  _updateOrbital(delta) {
    for (const sat of this.satellites) sat.update(delta)
    for (const link of this.islLinks) link.update()
    if (this._beaconRing && this._moonGroup?.visible) {
      const s = 1 + Math.sin(Date.now() * 0.003) * 0.3
      this._beaconRing.scale.setScalar(s)
      this._beaconRing.material.opacity = 0.3 + Math.sin(Date.now() * 0.004) * 0.2
    }
  }

  // ── Переключение режима камеры ─────────────────────────────────────────────
  get viewMode() { return this._viewMode }

  toggleView() {
    if (this._viewMode === 'ground') {
      // Сохраняем текущую позицию/цель перед переходом на орбиту
      this.controls.getPosition(this._groundCam.pos)
      this.controls.getTarget(this._groundCam.target)

      this._viewMode = 'orbital'
      this.controls.maxDistance    = 5_795_000
      this.controls.maxPolarAngle  = Math.PI
      this.controls.minDistance    = 58_000

      // Плавный переход к орбитальной камере (CAM_TRANSITION_SECS сек)
      const op = this._orbitalCam.pos
      const ot = this._orbitalCam.target
      this.controls.setLookAt(
        op.x, op.y, op.z,
        ot.x, ot.y, ot.z,
        true,  // enable smooth transition
      )

      this._setOrbitalVisibility(true)
      this.lighting.setMode('orbital')
    } else {
      // Сохраняем орбитальную позицию на случай возврата
      this.controls.getPosition(this._orbitalCam.pos)
      this.controls.getTarget(this._orbitalCam.target)

      this._viewMode = 'ground'
      this.controls.maxDistance    = 800
      this.controls.maxPolarAngle  = Math.PI / 2.2
      this.controls.minPolarAngle  = 0.15
      this.controls.minDistance    = 20

      const gp = this._groundCam.pos
      const gt = this._groundCam.target
      this.controls.setLookAt(
        gp.x, gp.y, gp.z,
        gt.x, gt.y, gt.z,
        true,
      )

      this._setOrbitalVisibility(false)
      this.lighting.setMode('ground')
    }
  }

  /** Привязать Y объекта к поверхности рельефа. */
  _snapToTerrain(obj, useMaxRadius = false) {
    if (!obj) return
    if (obj.userData.fixedY != null) {
      obj.position.y = obj.userData.fixedY
      return
    }
    if (!this.terrain.hiresMesh && !this.terrain.mesh) return
    const terrainY = this.terrain.getHeightAt(obj.position.x, obj.position.z, useMaxRadius ? 20 : 0)
    if (terrainY === null) return
    const yBelow = obj.userData.yBelowOrigin ?? 0
    obj.position.y = terrainY + yBelow
  }

  resize(width, height) {
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
    this.composer.setSize(width, height)
  }

  dispose() {
    for (const sat  of this.satellites)  sat.dispose()
    for (const path of this.orbitPaths)  path.dispose()
    for (const link of this.islLinks)    link.dispose()
    this._disposeMoon()
    if (this._moonGroup) this.scene.remove(this._moonGroup)
    this._disposeGroundObjects()
    this.radiationOverlay.dispose()
    this.layoutEditor?.dispose()
    this.physics.dispose()
    this.navMesh.dispose()
    this.renderer.dispose()
    this.controls.dispose()
    window.removeEventListener('keydown', this._onKeyDown)
    window.removeEventListener('keyup', this._onKeyUp)
  }
}
