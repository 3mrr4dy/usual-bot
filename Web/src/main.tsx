import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from '@/App'
import { watchChatPreferences } from '@/features/settings/chatPreferences'
// Running routines reach the sidebar only if this loads before a gateway starts.
import '@/model/profile/ProfileFeatures'
import { apply as applyAppearance } from '@/theme/appearance'
// The installable app and Web Push: the service worker, and the browser's install prompt, which comes early.
import { registerServiceWorker } from '@/features/notifications/pwa'
import './styles.css'
import '@/theme/arabicFont'

applyAppearance()
const stopPreferences = watchChatPreferences()
if (import.meta.hot) import.meta.hot.dispose(stopPreferences)
registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
)
