<template>
  <div class="game-root">
    <GameCanvas />
    <GameHUD />
    <LoadingOverlay />
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import GameCanvas from './components/GameCanvas.vue'
import GameHUD from './components/GameHUD.vue'
import LoadingOverlay from './components/LoadingOverlay.vue'
import { initWebSocket } from './composables/useWebSocket.js'

onMounted(() => initWebSocket())
</script>

<style>
.game-root {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--c-bg);
}
</style>
