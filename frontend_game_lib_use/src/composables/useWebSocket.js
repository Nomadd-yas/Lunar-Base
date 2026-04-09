import { useSimulationStore } from '../stores/simulation'

let ws = null
let reconnectTimer = null
let initialized = false

// Уникальный ID комнаты для этой вкладки (каждый пользователь — своя симуляция)
let roomId = null

function getRoomId() {
  if (roomId) return roomId
  // Проверяем URL-параметр (для шаринга ссылки на одну комнату)
  const params = new URLSearchParams(window.location.search)
  roomId = params.get('room') || crypto.randomUUID()
  // Сохраняем в URL без перезагрузки (чтобы можно было скопировать ссылку)
  if (!params.has('room')) {
    const url = new URL(window.location)
    url.searchParams.set('room', roomId)
    window.history.replaceState({}, '', url)
  }
  return roomId
}

function getWsUrl() {
  const backendUrl = import.meta.env.VITE_BACKEND_URL
  if (backendUrl) {
    // http://host:port → ws://host:port, https://... → wss://...
    const wsBase = backendUrl.replace(/^http/, 'ws')
    return `${wsBase}/ws/sim/${getRoomId()}`
  }
  // Dev fallback: через Vite proxy (тот же хост)
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws/sim/${getRoomId()}`
}

function connect() {
  const store = useSimulationStore()

  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return
  }

  ws = new WebSocket(getWsUrl())

  ws.onopen = () => {
    store.connected = true
  }

  ws.onclose = () => {
    store.connected = false
    reconnect()
  }

  ws.onerror = () => {
    ws.close()
  }

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data)
      store.updateState(data)
    } catch (e) {
      console.error('Failed to parse WS message:', e)
    }
  }
}

function reconnect() {
  clearTimeout(reconnectTimer)
  reconnectTimer = setTimeout(connect, 2000)
}

function sendAction(eventType, params = {}) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ event_type: eventType, params }))
  }
}

export function initWebSocket() {
  if (!initialized) {
    initialized = true
    connect()
  }
}

export function useWebSocket() {
  return { sendAction, initWebSocket, getRoomId }
}
