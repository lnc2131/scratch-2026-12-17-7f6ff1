import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { ProfileProvider } from './lib/profile'
import { DEV_PHONE } from './lib/supabase'
import Landing from './pages/Landing'
import { Login, ResetPassword, Signup, UpdatePassword } from './pages/Auth'

const Dashboard = lazy(() => import('./dashboard/Dashboard'))
const Settings = lazy(() => import('./settings/Settings'))
const DevPhone = lazy(() => import('./pages/DevPhone'))

const Blank = () => <div className="min-h-screen bg-black" />

export default function App() {
  const { session, loading } = useAuth()
  if (loading) return <Blank />

  const signedIn = session ? (
    <ProfileProvider userId={session.user.id}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/account/:section?" element={<Settings />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/signup" element={<Navigate to="/" replace />} />
        <Route path="/update-password" element={<UpdatePassword />} />
        {DEV_PHONE && <Route path="/dev/phone" element={<DevPhone />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ProfileProvider>
  ) : (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/reset" element={<ResetPassword />} />
      <Route path="/update-password" element={<UpdatePassword />} />
      {DEV_PHONE && <Route path="/dev/phone" element={<DevPhone />} />}
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )

  return <Suspense fallback={<Blank />}>{signedIn}</Suspense>
}
