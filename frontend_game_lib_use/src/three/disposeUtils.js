/**
 * Полностью освобождает Three.js Object3D: геометрия + материалы + все текстуры.
 * material.dispose() сам по себе НЕ освобождает текстуры — их нужно удалять явно.
 */
const TEX_PROPS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
  'aoMap', 'lightMap', 'alphaMap', 'displacementMap', 'envMap',
  'specularMap', 'clearcoatMap', 'clearcoatNormalMap', 'transmissionMap',
]

export function disposeMaterial(m) {
  if (!m) return
  for (const k of TEX_PROPS) m[k]?.dispose()
  m.dispose()
}

export function disposeObject3D(obj) {
  obj.traverse(child => {
    if (!child.isMesh) return
    child.geometry?.dispose()
    const mats = Array.isArray(child.material) ? child.material : [child.material]
    for (const m of mats) disposeMaterial(m)
  })
}
