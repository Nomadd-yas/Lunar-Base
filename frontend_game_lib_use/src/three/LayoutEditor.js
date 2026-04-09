/**
 * LayoutEditor — визуальное перетаскивание для размещения базовых модулей.
 *
 * E             — включить/выключить редактор
 * Клик модуля   — выбрать его (появляется гизмо TransformControls)
 * Перетащить ось — переместить модуль
 * G             — привязать выбранный модуль к рельефу
 * S             — вывести все позиции в консоль → вставить в BaseModules.js
 * Escape        — снять выделение
 */

import * as THREE from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { SCENE_UNIT_M } from './MoonConfig.js'

export class LayoutEditor {
  constructor(scene, camera, canvas, orbitControls, modules, terrain, groundGroup) {
    this._scene       = scene
    this._camera      = camera
    this._canvas      = canvas
    this._orbit       = orbitControls
    this._modules     = modules
    this._terrain     = terrain
    this._groundGroup = groundGroup

    this._enabled  = false
    this._selected = null

    // Three.js r163+: TransformControls НЕ является Object3D.
    // tc.getHelper() возвращает Object3D (_root) для добавления в сцену.
    // attach()/detach() управляют _root.visible автоматически — не устанавливать tc.visible напрямую.
    // SceneManager делает: scene.add(layoutEditor._tc.getHelper())
    this._tc = new TransformControls(camera, canvas)
    this._tc.setMode('translate')
    this._tc.size = 0.3

    this._justDragged = false
    this._tc.addEventListener('dragging-changed', (e) => {
      orbitControls.enabled = !e.value
      if (!e.value) this._justDragged = true   // перетаскивание завершилось → пропустить следующий рейкаст pointerup
    })

    this._raycaster = new THREE.Raycaster()
    this._mouse     = new THREE.Vector2()

    this._onKeyDown   = this._onKeyDown.bind(this)
    this._onPointerUp = this._onPointerUp.bind(this)

    document.addEventListener('keydown', this._onKeyDown)
  }

  // ── Переключение ─────────────────────────────────────────────────────────────
  toggle() {
    this._enabled = !this._enabled
    if (this._enabled) {
      this._canvas.addEventListener('pointerup', this._onPointerUp)
      this._showOverlay('РЕДАКТОР КОМПОНОВКИ  |  Клик → выбор  |  G = привязка к рельефу  |  S = сохранить позиции  |  E = выход')
      console.log('%c[LayoutEditor] ON', 'color:#00ff88;font-weight:bold')
    } else {
      this._canvas.removeEventListener('pointerup', this._onPointerUp)
      this._deselect()
      this._hideOverlay()
      console.log('%c[LayoutEditor] OFF', 'color:#888')
    }
  }

  // ── Клавиши ───────────────────────────────────────────────────────────────
  _onKeyDown(e) {
    const k = e.key.toLowerCase()
    if (k === 'e') { this.toggle(); return }
    if (!this._enabled) return
    if (k === 'escape')   { this._deselect(); return }
    if (k === 'g')        { this._snapSelected(); return }
    if (k === 's')        { this._printLayout(); return }
    if (k === 't')        { this._tc.setMode('translate'); return }
    if (k === 'r')        { this._tc.setMode('rotate'); return }
  }

  // ── Клик для выбора ────────────────────────────────────────────────────
  _onPointerUp(e) {
    // После перетаскивания TC срабатывает dragging-changed (устанавливает _justDragged=true), затем pointerup.
    // Пропускаем рейкаст, чтобы выделение не снималось после перемещения модуля.
    if (this._justDragged) { this._justDragged = false; return }

    const rect = this._canvas.getBoundingClientRect()
    this._mouse.set(
      ((e.clientX - rect.left) / rect.width)  * 2 - 1,
      -((e.clientY - rect.top)  / rect.height) * 2 + 1,
    )
    this._raycaster.setFromCamera(this._mouse, this._camera)

    // Рейкастинг только по мешам модулей — пропускаем рельеф и другие объекты
    const meshes = []
    this._groundGroup.traverse(obj => {
      if (obj.isMesh && obj.userData?.moduleId) meshes.push(obj)
    })

    const hits = this._raycaster.intersectObjects(meshes, false)
    if (!hits.length) return   // клик на пустое место → оставить текущее выделение

    // Поднимаемся от попавшего меша, чтобы найти прямого потомка groundGroup
    let obj = hits[0].object
    while (obj && obj.parent !== this._groundGroup) obj = obj.parent
    if (!obj) return

    this._select(obj)
  }

  _select(obj) {
    this._selected = obj
    this._tc.attach(obj)   // автоматически устанавливает _root.visible = true
    const id = obj.userData?.moduleId ?? obj.name ?? '?'
    console.log(
      `%c[LayoutEditor] Selected: ${id}`,
      'color:#00ff88',
      `pos x=${(obj.position.x * SCENE_UNIT_M).toFixed(1)}m  z=${(obj.position.z * SCENE_UNIT_M).toFixed(1)}m`,
    )
  }

  _deselect() {
    this._selected = null
    this._tc.detach()      // автоматически устанавливает _root.visible = false
  }

  // ── Привязка к рельефу ────────────────────────────────────────────────────
  _snapSelected() {
    if (!this._selected) { console.warn('[LayoutEditor] ничего не выбрано'); return }
    const obj = this._selected
    // Позиция в координатах сцены внутри groundGroup; getHeightAt ожидает локальные groundGroup
    const localPos = obj.position    // уже в локальных координатах groundGroup
    const y = this._terrain.getHeightAt(localPos.x, localPos.z, 20)
    if (y === null) { console.warn('[LayoutEditor] рельеф не готов'); return }
    const yBelow = obj.userData?.yBelowOrigin ?? 0
    obj.position.y = y + yBelow
    console.log(`%c[LayoutEditor] Snapped → Y=${obj.position.y.toFixed(5)}`, 'color:#00ff88')
  }

  // ── Вывод компоновки ───────────────────────────────────────────────────────
  _printLayout() {
    console.log('%c══ КОМПОНОВКА (скопируй в BaseModules.js) ══', 'color:#ffaa00;font-weight:bold')
    this._groundGroup.children.forEach(obj => {
      const id = obj.userData?.moduleId
      if (!id) return
      const xM = +(obj.position.x * SCENE_UNIT_M).toFixed(1)
      const zM = +(obj.position.z * SCENE_UNIT_M).toFixed(1)
      console.log(
        `  %c${id.padEnd(14)}%c pos: [${String(xM).padStart(7)}, ${String(zM).padStart(7)}] m`,
        'color:#00ff88', 'color:#fff',
      )
    })
    console.log('%c════════════════════════════════════════', 'color:#ffaa00')
  }

  // ── HUD (экранный дисплей) ────────────────────────────────────────────────────────────────
  _showOverlay(text) {
    let el = document.getElementById('__layout_hud__')
    if (!el) {
      el = document.createElement('div')
      el.id = '__layout_hud__'
      Object.assign(el.style, {
        position: 'fixed', top: '10px', left: '50%', transform: 'translateX(-50%)',
        background: 'rgba(0,0,0,.8)', color: '#00ff88',
        font: '13px monospace', padding: '5px 14px',
        border: '1px solid #00ff88', borderRadius: '4px',
        zIndex: 9999, pointerEvents: 'none',
      })
      document.body.appendChild(el)
    }
    el.textContent = text
    el.style.display = 'block'
  }

  _hideOverlay() {
    const el = document.getElementById('__layout_hud__')
    if (el) el.style.display = 'none'
  }

  dispose() {
    document.removeEventListener('keydown', this._onKeyDown)
    this._canvas.removeEventListener('pointerup', this._onPointerUp)
    this._tc.dispose()
    this._scene.remove(this._tc._root)
    this._hideOverlay()
  }
}
