import * as THREE from 'three'

const PARTICLE_COUNT = 500

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene
    this.particles = null
    this.velocities = []
    this.lifetimes = []
    this.ages = []
    this.activeCount = 0
  }

  init() {
    const geometry = new THREE.BufferGeometry()
    const positions = new Float32Array(PARTICLE_COUNT * 3)
    const colors = new Float32Array(PARTICLE_COUNT * 3)
    const sizes = new Float32Array(PARTICLE_COUNT)

    const baseColor = new THREE.Color(0xD2B48C) // бежево-коричневый

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      positions[i * 3] = 0
      positions[i * 3 + 1] = -100 // скрыто под землёй
      positions[i * 3 + 2] = 0
      colors[i * 3] = baseColor.r
      colors[i * 3 + 1] = baseColor.g
      colors[i * 3 + 2] = baseColor.b
      sizes[i] = 0
      this.velocities.push(new THREE.Vector3())
      this.lifetimes.push(0)
      this.ages.push(0)
    }

    const posAttr  = new THREE.BufferAttribute(positions, 3); posAttr.setUsage(THREE.DynamicDrawUsage)
    const colAttr  = new THREE.BufferAttribute(colors, 3);    colAttr.setUsage(THREE.DynamicDrawUsage)
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);     sizeAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', posAttr)
    geometry.setAttribute('color', colAttr)
    geometry.setAttribute('size', sizeAttr)

    const material = new THREE.PointsMaterial({
      size: 0.5,
      vertexColors: true,
      transparent: true,
      opacity: 0.7,
      sizeAttenuation: true,
      depthWrite: false,
    })

    this.particles = new THREE.Points(geometry, material)
    this.scene.add(this.particles)
  }

  _emitParticle(x, z) {
    // Ищем мёртвую частицу
    let idx = -1
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      if (this.ages[i] >= this.lifetimes[i]) {
        idx = i
        break
      }
    }
    if (idx === -1) return

    const positions = this.particles.geometry.attributes.position.array
    const sizes = this.particles.geometry.attributes.size.array

    positions[idx * 3] = x + (Math.random() - 0.5) * 2
    positions[idx * 3 + 1] = 0.5
    positions[idx * 3 + 2] = z + (Math.random() - 0.5) * 2

    this.velocities[idx].set(
      (Math.random() - 0.5) * 3,
      Math.random() * 4 + 2,
      (Math.random() - 0.5) * 3
    )
    this.lifetimes[idx] = 1.5 + Math.random() * 1.0
    this.ages[idx] = 0
    sizes[idx] = 0.3 + Math.random() * 0.4
  }

  update(roverState, dustState, delta) {
    if (!this.particles) return

    const positions = this.particles.geometry.attributes.position.array
    const sizes = this.particles.geometry.attributes.size.array

    // Выброс частиц за ровером
    if (roverState?.dust_trail_active) {
      const [rx, rz] = roverState.position
      const emitCount = Math.ceil(delta * 30)
      for (let i = 0; i < emitCount; i++) {
        this._emitParticle(rx, rz)
      }
    }

    // Атмосферная пыль при высоком contamination (пылевая буря)
    const contamination = dustState?.contamination ?? 0
    if (contamination > 0.2) {
      const stormRate = (contamination - 0.2) * 25  // до ~20 частиц/сек при 100%
      const stormCount = Math.ceil(delta * stormRate)
      for (let i = 0; i < stormCount; i++) {
        // Случайная позиция вокруг базы (-500..500)
        const sx = (Math.random() - 0.5) * 1000
        const sz = (Math.random() - 0.5) * 1000
        this._emitParticle(sx, sz)
      }
    }

    // Обновление существующих частиц
    const gravity = -6.0 // лунная гравитация ~1.6 м/с², преувеличена для визуального эффекта

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      if (this.ages[i] >= this.lifetimes[i]) {
        sizes[i] = 0
        continue
      }

      this.ages[i] += delta
      const t = this.ages[i] / this.lifetimes[i]

      this.velocities[i].y += gravity * delta
      positions[i * 3] += this.velocities[i].x * delta
      positions[i * 3 + 1] += this.velocities[i].y * delta
      positions[i * 3 + 2] += this.velocities[i].z * delta

      // Не опускаться ниже земли
      if (positions[i * 3 + 1] < 0) {
        positions[i * 3 + 1] = 0
        this.velocities[i].y = 0
        this.velocities[i].x *= 0.5
        this.velocities[i].z *= 0.5
      }

      // Затухание
      sizes[i] = (1 - t) * 0.5
    }

    this.particles.geometry.attributes.position.needsUpdate = true
    this.particles.geometry.attributes.size.needsUpdate = true
  }

  dispose() {
    if (!this.particles) return
    this.particles.geometry.dispose()
    this.particles.material.dispose()
    this.scene.remove(this.particles)
    this.particles = null
    this.velocities = []
    this.lifetimes = []
    this.ages = []
    this.activeCount = 0
  }
}
