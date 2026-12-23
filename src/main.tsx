import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/theme.css'
import { App } from './ui/App'
import { loadManifest } from './ui/derive'
import { restoreSession } from './ui/store'

await loadManifest()
restoreSession()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
