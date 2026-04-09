import * as THREE from 'three'

const Y_OFFSET = 2.3  // метры над поверхностью для видимости линии
const WP_RADIUS = 1.5 // радиус маркеров waypoint
const MAX_PATH_POINTS = 64  // макс. точек в буфере пути

// Переиспользуемые объекты (избегаем new на каждый кадр)
const _start = new THREE.Vector3()
const _end   = new THREE.Vector3()
const _mid   = new THREE.Vector3()

export class RoverTrajectory {
  constructor(scene) {
    this.scene = scene
    this.line = null
    this._wpMarkers = []  // сферы waypoints
    this._wpGeo = null
    this._wpMat = null
    this._posBuffer = null       // переиспользуемый Float32Array
    this._posAttr = null         // BufferAttribute (position)
    this._distBuffer = null      // переиспользуемый Float32Array (lineDistance)
    this._distAttr = null        // BufferAttribute (lineDistance)
    this._dirty = false          // нужно ли пересчитать dash distances
  }

  init() {
    // Предварительно выделяем буферы максимального размера
    this._posBuffer  = new Float32Array(MAX_PATH_POINTS * 3)
    this._distBuffer = new Float32Array(MAX_PATH_POINTS)

    this._posAttr  = new THREE.BufferAttribute(this._posBuffer, 3)
    this._posAttr.setUsage(THREE.DynamicDrawUsage)
    this._distAttr = new THREE.BufferAttribute(this._distBuffer, 1)
    this._distAttr.setUsage(THREE.DynamicDrawUsage)

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', this._posAttr)
    // Устанавливаем lineDistance ОДИН РАЗ — дальше обновляем массив вручную
    geo.setAttribute('lineDistance', this._distAttr)

    const mat = new THREE.LineDashedMaterial({
      color: 0x44aaff,
      dashSize: 46,
      gapSize: 29,
      linewidth: 1,
    })
    this.line = new THREE.Line(geo, mat)
    this.line.visible = false
    this.scene.add(this.line)

    // Переиспользуемая геометрия и материал для waypoint маркеров
    this._wpGeo = new THREE.SphereGeometry(WP_RADIUS, 8, 6)
    this._wpMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, transparent: true, opacity: 0.6 })
  }

  /**
   * Вручную пересчитать lineDistance (вместо computeLineDistances(),
   * который создаёт новый BufferAttribute каждый вызов — утечка GPU).
   */
  _updateLineDistances(count) {
    this._distBuffer[0] = 0
    for (let i = 1; i < count; i++) {
      const i3 = i * 3
      const p3 = (i - 1) * 3
      const dx = this._posBuffer[i3]     - this._posBuffer[p3]
      const dy = this._posBuffer[i3 + 1] - this._posBuffer[p3 + 1]
      const dz = this._posBuffer[i3 + 2] - this._posBuffer[p3 + 2]
      this._distBuffer[i] = this._distBuffer[i - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz)
    }
    this._distAttr.needsUpdate = true
  }

  /** Записывает массив точек в предвыделённый буфер */
  _writePointsFromArray(points) {
    const count = Math.min(points.length, MAX_PATH_POINTS)
    for (let i = 0; i < count; i++) {
      const p = points[i]
      this._posBuffer[i * 3]     = p.x
      this._posBuffer[i * 3 + 1] = p.y
      this._posBuffer[i * 3 + 2] = p.z
    }
    this._posAttr.needsUpdate = true
    this.line.geometry.setDrawRange(0, count)
    this._updateLineDistances(count)
  }

  /**
   * @param {object} roverState — состояние ровера из бэкенда
   * @param {THREE.Vector3[]} [navPath] — реальный NavMesh путь (локальные координаты groundGroup)
   */
  update(roverState, navPath) {
    if (!this.line || !roverState) return

    const moving = roverState.state === 'moving' || roverState.state === 'returning'
    if (!moving || !roverState.target) {
      this.line.visible = false
      this._hideWaypoints()
      return
    }

    // Если есть NavMesh путь — рисуем реальный маршрут
    if (navPath && navPath.length >= 2) {
      const count = Math.min(navPath.length, MAX_PATH_POINTS)
      for (let i = 0; i < count; i++) {
        const p = navPath[i]
        this._posBuffer[i * 3]     = p.x
        this._posBuffer[i * 3 + 1] = (p.y || 0) + Y_OFFSET
        this._posBuffer[i * 3 + 2] = p.z
      }
      this._posAttr.needsUpdate = true
      this.line.geometry.setDrawRange(0, count)
      this._updateLineDistances(count)
      this.line.visible = true
      this._showWaypoints(navPath)
      return
    }

    // Fallback: прямая линия (NavMesh ещё не готов) — без CatmullRomCurve3
    const [rx, rz] = roverState.position
    const [tx, tz] = roverState.target
    this._posBuffer[0] = rx;  this._posBuffer[1] = Y_OFFSET; this._posBuffer[2] = rz
    this._posBuffer[3] = tx;  this._posBuffer[4] = Y_OFFSET; this._posBuffer[5] = tz
    this._posAttr.needsUpdate = true
    this.line.geometry.setDrawRange(0, 2)
    this._updateLineDistances(2)
    this.line.visible = true
    this._hideWaypoints()
  }

  _showWaypoints(navPath) {
    // Убираем лишние маркеры
    while (this._wpMarkers.length > navPath.length) {
      const m = this._wpMarkers.pop()
      this.scene.remove(m)
    }
    // Создаём недостающие
    while (this._wpMarkers.length < navPath.length) {
      const m = new THREE.Mesh(this._wpGeo, this._wpMat)
      m.visible = false
      this.scene.add(m)
      this._wpMarkers.push(m)
    }
    // Обновляем позиции
    for (let i = 0; i < navPath.length; i++) {
      const p = navPath[i]
      this._wpMarkers[i].position.set(p.x, (p.y || 0) + Y_OFFSET, p.z)
      this._wpMarkers[i].visible = true
    }
  }

  _hideWaypoints() {
    for (const m of this._wpMarkers) m.visible = false
  }

  getTooltipText(roverState) {
    if (!roverState) return null
    const t = roverState.target
    if (roverState.state === 'moving' && t)
      return `Sampling crater at (${t[0]}, ${t[1]})`
    if (roverState.state === 'returning')
      return `Returning to base — battery ${roverState.battery.toFixed(0)}%`
    return null
  }

  dispose() {
    this.line?.geometry.dispose()
    this.line?.material.dispose()
    if (this.line) this.scene.remove(this.line)
    this.line = null
    for (const m of this._wpMarkers) this.scene.remove(m)
    this._wpMarkers = []
    this._wpGeo?.dispose()
    this._wpMat?.dispose()
  }
}
