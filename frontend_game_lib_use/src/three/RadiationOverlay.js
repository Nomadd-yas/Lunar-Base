import * as THREE from 'three'

/**
 * RadiationOverlay — проекция радиационной карты на рельеф + DOM-вспышка.
 *
 * Плоскость с ShaderMaterial лежит чуть выше рельефа. Шейдер рисует
 * радиальный градиент от центра базы: зелёный→жёлтый→красный, интенсивность
 * зависит от текущего уровня радиации (u_level).
 * DOM-overlay остаётся только для кратковременной белой вспышки.
 */

const VERT = /* glsl */ `
  varying vec2 vWorldXZ;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldXZ = worldPos.xz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const FRAG = /* glsl */ `
  uniform float u_level;   // мкЗв/ч
  uniform vec2  u_center;  // центр базы в world XZ
  varying vec2  vWorldXZ;

  // Нор��ализованный уровень: 0 = безопасно (< 40), 1 = критично (> 400)
  void main() {
    float dist = length(vWorldXZ - u_center);

    // Радиальное затухание: максимум в центре, ослабевает к краям
    float radial = 1.0 - smoothstep(0.0, 2000.0, dist);

    // Нормализуем уровень радиации
    float norm = clamp((u_level - 30.0) / 400.0, 0.0, 1.0);

    // Цвет: зелёный → жёлтый → красный
    vec3 green  = vec3(0.0, 1.0, 0.4);
    vec3 yellow = vec3(1.0, 0.8, 0.0);
    vec3 red    = vec3(1.0, 0.1, 0.0);
    vec3 col = norm < 0.5
      ? mix(green, yellow, norm * 2.0)
      : mix(yellow, red, (norm - 0.5) * 2.0);

    float alpha = norm * radial * 0.25;
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, alpha);
  }
`

export class RadiationOverlay {
  /**
   * @param {THREE.Group} groundGroup — группа рельефа (для добавления меша)
   */
  constructor(groundGroup) {
    this._groundGroup = groundGroup
    this._mesh = null
    this._material = null
    // DOM overlay — только для белой вспышки
    this.flashEl = null
    this.wasFlareActive = false
  }

  init() {
    // ── Шейдерная плоскость на рельефе ──────────────────────────────────
    const geo = new THREE.PlaneGeometry(4000, 4000, 1, 1)
    geo.rotateX(-Math.PI / 2)  // горизонтально

    this._material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        u_level:  { value: 26.0 },
        u_center: { value: new THREE.Vector2(-200, -60) },  // примерный центр базы
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    })

    this._mesh = new THREE.Mesh(geo, this._material)
    this._mesh.position.y = 0.5  // чуть выше рельефа
    this._mesh.renderOrder = 1
    if (this._groundGroup) {
      this._groundGroup.add(this._mesh)
    }

    // ── DOM-вспышка ──────────────────────────────────────────────────────
    this.flashEl = document.createElement('div')
    this.flashEl.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100%; height: 100%;
      pointer-events: none; z-index: 101; opacity: 0;
      background-color: white; transition: opacity 0.15s;
    `
    document.body.appendChild(this.flashEl)
  }

  update(radiationState) {
    if (!radiationState) return

    // Вспышка при начале шторма
    if (radiationState.solar_flare_active && !this.wasFlareActive) {
      if (this.flashEl) {
        this.flashEl.style.opacity = '0.4'
        setTimeout(() => { if (this.flashEl) this.flashEl.style.opacity = '0' }, 200)
      }
    }
    this.wasFlareActive = radiationState.solar_flare_active

    // Обновляем uniform шейдера
    if (this._material) {
      this._material.uniforms.u_level.value = radiationState.level_usv ?? 26.0
    }
  }

  dispose() {
    if (this._mesh) {
      this._mesh.geometry.dispose()
      this._material?.dispose()
      this._groundGroup?.remove(this._mesh)
    }
    this._mesh = null
    this._material = null
    this.flashEl?.remove()
  }
}
