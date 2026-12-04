import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import StudentAttendance from './StudentAttendance'
import Management from './Management'

const path = window.location.pathname.split('/').filter(Boolean)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {path[0] === 'attendance' && path[1] ? (
      <StudentAttendance publicId={path[1]} />
    ) : path[0] === 'manage' && path[1] ? (
      <Management token={path[1]} />
    ) : (
      <App />
    )}
  </StrictMode>,
)
