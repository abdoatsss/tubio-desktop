import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/global.css'
import { App } from './App'
import { installAudioRouting } from './utils/audioRouting'
import { installTvNavigation } from './utils/tvNavigation'

installAudioRouting()
installTvNavigation()

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>
)
