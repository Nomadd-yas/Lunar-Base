import * as THREE from 'three'
import { MODULE_POSITIONS, MODULE_SIZES } from './MoonConfig.js'

// Цвета заливки модулей (отображаются как прозрачный объём при выборе)
const MODULE_FILL_COLORS = {
  habitat: 0x00ff88,
  lab:     0x44aaff,
  energy:  0xffaa00,
  airlock: 0xff4488,
  storage: 0xaa88ff,
}

// Определения зон из MoonConfig (научный масштаб, из габаритов GLB)
const MODULE_IDS = ['habitat', 'lab', 'energy', 'airlock', 'storage']

export class ModuleZones {
  constructor(scene) {
    this.scene = scene
    this.fills = {}   // moduleId → Mesh
    this.selected = null
  }

  init() {
    for (const id of MODULE_IDS) {
      const [px, pz] = MODULE_POSITIONS[id]
      const [sx, sy, sz] = MODULE_SIZES[id]
      const color = MODULE_FILL_COLORS[id] ?? 0x00ff88

      const geo = new THREE.BoxGeometry(sx, sy, sz)
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(px, sy / 2, pz)
      this.scene.add(mesh)
      this.fills[id] = mesh
    }
  }

  setSelection(moduleId) {
    this.selected = moduleId
    for (const [id, mesh] of Object.entries(this.fills)) {
      mesh.material.opacity = id === moduleId ? 0.07 : 0
    }
  }

  clearSelection() {
    this.selected = null
    for (const mesh of Object.values(this.fills)) {
      mesh.material.opacity = 0
    }
  }

  // Оставлено для совместимости, но больше не используется для рейкастинга
  getHitboxes() { return [] }
  getHitboxByModuleId() { return null }
  update() {}

  dispose() {
    for (const mesh of Object.values(this.fills)) {
      mesh.geometry.dispose()
      mesh.material.dispose()
      this.scene.remove(mesh)
    }
    this.fills = {}
    this.selected = null
  }
}
