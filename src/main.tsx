import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/global.css'
import App from './App.tsx'

// After a new deploy, an open tab may ask for a code file that no longer exists.
// Reload once to pick up the new version (the error screen covers a second failure).
window.addEventListener('vite:preloadError', (event) => {
  try {
    if (sessionStorage.getItem('puff.reloadedForUpdate')) return
    sessionStorage.setItem('puff.reloadedForUpdate', '1')
  } catch {
    return
  }
  event.preventDefault()
  window.location.reload()
})
window.addEventListener('load', () => {
  try {
    sessionStorage.removeItem('puff.reloadedForUpdate')
  } catch {
    // Storage unavailable; the guard above just won't persist.
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
