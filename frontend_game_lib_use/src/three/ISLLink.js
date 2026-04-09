import * as THREE from 'three'

/**
 * ISLLink — межспутниковый коммуникационный луч между двумя спутниками.
 *
 * Визуализация: линия между позициями спутников, цвет по качеству сигнала.
 * Зелёный = хороший линк, жёлтый = деградировавший, красный = потерян (слишком далеко / заблокирован).
 */
const MAX_RANGE = 347_700  // метры (было 300 × 1159) — за этим пределом линк теряется

export class ISLLink {
  constructor(scene, satA, satB, params = {}) {
    this.scene = scene
    this.satA  = satA
    this.satB  = satB
    this.id    = params.id ?? `${satA.id}-${satB.id}`

    this.signalStrength = 1  // 0–1
    this.active = true

    // Геометрия луча (две точки, обновляется каждый кадр)
    const positions = new Float32Array(6)  // 2 вершины × 3 компонента
    const posAttr = new THREE.BufferAttribute(positions, 3)
    posAttr.setUsage(THREE.DynamicDrawUsage)
    this._geo = new THREE.BufferGeometry()
    this._geo.setAttribute('position', posAttr)

    this._mat = new THREE.LineBasicMaterial({
      color: 0x00ff88,
      transparent: true,
      opacity: 0.7,
      linewidth: 1,
    })

    this.line = new THREE.Line(this._geo, this._mat)
    this.line.frustumCulled = false
    scene.add(this.line)
  }

  update() {
    const posA = this.satA.getPosition()
    const posB = this.satB.getPosition()
    const dist = posA.distanceTo(posB)

    // Сила сигнала в зависимости от расстояния
    if (dist > MAX_RANGE) {
      this.signalStrength = 0
      this.active = false
    } else {
      this.signalStrength = Math.max(0, 1 - (dist / MAX_RANGE) * 0.7)
      this.active = true
    }

    // Обновляем позиции линии
    const posArr = this._geo.attributes.position.array
    posArr[0] = posA.x; posArr[1] = posA.y; posArr[2] = posA.z
    posArr[3] = posB.x; posArr[4] = posB.y; posArr[5] = posB.z
    this._geo.attributes.position.needsUpdate = true

    // Цвет: зелёный → жёлтый → красный в зависимости от сигнала
    if (this.signalStrength > 0.6) {
      this._mat.color.setHex(0x00ff88)  // зелёный
    } else if (this.signalStrength > 0.3) {
      this._mat.color.setHex(0xffaa00)  // жёлтый
    } else if (this.active) {
      this._mat.color.setHex(0xff4444)  // красный
    }

    this._mat.opacity = this.active ? 0.5 + this.signalStrength * 0.4 : 0
    this.line.visible = this.active
  }

  dispose() {
    this.scene.remove(this.line)
    this._geo.dispose()
    this._mat.dispose()
  }
}
