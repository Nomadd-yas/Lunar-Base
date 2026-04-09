import * as THREE from 'three'
import { MOON_RADIUS, MOON_CENTER_Y, TB_POSITION_OFFSET } from './MoonConfig.js'

const SEGMENTS = 128

export class OrbitPath {
  constructor(scene, params = {}) {
    this.scene = scene

    const a    = MOON_RADIUS + (params.altitude ?? 92_720)
    const e    = params.eccentricity ?? 0.02
    const incl = params.inclination  ?? Math.PI / 2
    const raan = params.raan         ?? 0
    const color = params.color ?? 0x44aaff

    const b    = a * Math.sqrt(1 - e * e)
    const cosI = Math.cos(incl)
    const sinI = Math.sin(incl)
    const cosR = Math.cos(raan)
    const sinR = Math.sin(raan)

    const points = []
    for (let i = 0; i <= SEGMENTS; i++) {
      const t  = (i / SEGMENTS) * Math.PI * 2

      // Перифокальная система
      const ox = a * Math.cos(t)
      const oz = b * Math.sin(t)

      // Наклонение вокруг X
      const px = ox
      const py = -oz * sinI
      const pz =  oz * cosI

      // RAAN вокруг Y
      const fx =  px * cosR + pz * sinR
      const fz = -px * sinR + pz * cosR

      points.push(new THREE.Vector3(
        fx + TB_POSITION_OFFSET[0],
        MOON_CENTER_Y + py,
        fz + TB_POSITION_OFFSET[1],
      ))
    }

    const geo = new THREE.BufferGeometry().setFromPoints(points)
    const mat = new THREE.LineDashedMaterial({
      color,
      dashSize: 17_385,
      gapSize:   9_272,
      transparent: true,
      opacity: 0.45,
    })

    this.line = new THREE.Line(geo, mat)
    this.line.computeLineDistances()
    scene.add(this.line)
  }

  dispose() {
    this.scene.remove(this.line)
    this.line.geometry.dispose()
    this.line.material.dispose()
  }
}
