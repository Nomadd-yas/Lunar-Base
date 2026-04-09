import { createI18n } from 'vue-i18n'
import ru from './ru.js'
import en from './en.js'

export const i18n = createI18n({
  legacy: false,         // Composition API mode
  locale: 'ru',         // язык по умолчанию — русский (целевая аудитория)
  fallbackLocale: 'en',
  messages: { ru, en },
})

// Хелпер для переключения языка из любого компонента
export function toggleLocale() {
  i18n.global.locale.value = i18n.global.locale.value === 'ru' ? 'en' : 'ru'
}
