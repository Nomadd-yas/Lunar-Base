import * as THREE from 'three'

const SELECTION_COLOR = new THREE.Color(0x00ff88)
const SELECTION_INTENSITY = 0.6
const PULSE_SPEED = 2.0

export class SelectionHighlight {
  constructor(scene) {
    this.scene = scene
    this._selected = []   // [{mesh, origColor, origIntensity}] — список выбранных мешей с сохранёнными параметрами
    this._time = 0
    this._active = false
  }

  setSelection(moduleId) {
    this.clearSelection()
    this.scene.traverse((obj) => {
      if (obj.isMesh && obj.userData.moduleId === moduleId && obj.material && obj.material.emissive) {
        const origMaterial = obj.material
        const mat = obj.material.clone()
        const origColor = obj.material.emissive.clone()
        const origIntensity = obj.material.emissiveIntensity
        obj.material = mat
        this._selected.push({ mesh: obj, origMaterial, origColor, origIntensity })
        mat.emissive.copy(SELECTION_COLOR)
        mat.emissiveIntensity = SELECTION_INTENSITY
      }
    })
    this._active = this._selected.length > 0
  }

  clearSelection() {
    for (const { mesh, origMaterial, origColor, origIntensity } of this._selected) {
      if (mesh.material && mesh.material !== origMaterial) {
        mesh.material.dispose()   // освободить клонированный материал
      }
      if (origMaterial) mesh.material = origMaterial
    }
    this._selected = []
    this._active = false
  }

  update(delta) {
    if (!this._active) return
    this._time += delta
    const pulse = (Math.sin(this._time * PULSE_SPEED) + 1) * 0.5
    const intensity = 0.2 + pulse * 0.5
    for (const { mesh } of this._selected) {
      if (mesh.material) mesh.material.emissiveIntensity = intensity
    }
  }
}
