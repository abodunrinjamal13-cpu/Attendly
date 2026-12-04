
import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  MapPin,
  ShieldCheck,
} from 'lucide-react'
import { supabase } from './lib/supabase'
import { LogoLockup } from './components/Logo'

type StudentFields = {
  fullName: boolean
  matricNumber: boolean
  registrationNumber: boolean
  department: boolean
}

type Session = {
  courseName: string
  requiredFields: StudentFields
  status: 'upcoming' | 'open' | 'closed'
  locationVerificationEnabled?: boolean
  locationRadiusMeters?: number | null
}

type Props = {
  publicId: string
}

type StudentLocation = {
  latitude: number
  longitude: number
  accuracy: number
}

function StudentAttendance({ publicId }: Props) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  const errorRef = useRef<HTMLDivElement>(null)

  const [values, setValues] = useState({
    fullName: '',
    matricNumber: '',
    registrationNumber: '',
    department: '',
  })

  // Load attendance and refresh every second while it is upcoming.
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let checking = false

    const loadSession = async (initial = false) => {
      if (!active || checking) return

      checking = true

      try {
        const { data, error } = await supabase.functions.invoke(
          'get-attendance',
          { body: { publicId } },
        )

        if (error || !data?.success) {
          console.error('Get attendance failed:', {
            error,
            data,
          })

          throw new Error(
            data?.error || error?.message || 'Could not load attendance.',
          )
        }

        if (!active) return

        setSession(data.session)

        if (initial) {
          setError('')
        }

        if (data.session.status === 'upcoming') {
          timer = setTimeout(() => {
            void loadSession()
          }, 1000)
        }
      } catch (err) {
        if (active && initial) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not load attendance.',
          )
        }
      } finally {
        checking = false

        if (active && initial) {
          setLoading(false)
        }
      }
    }

    void loadSession(true)

    return () => {
      active = false
      if (timer) clearTimeout(timer)
    }
  }, [publicId])

  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }
  }, [error])

  const updateField = (field: keyof typeof values, value: string) => {
    setValues((previous) => ({
      ...previous,
      [field]: value,
    }))
    setError('')
  }

  const getStudentLocation = (): Promise<StudentLocation> => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(
          new Error(
            'Your browser does not support location verification. Please use a supported browser.',
          ),
        )
        return
      }

      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
          })
        },
        (geoError) => {
          if (geoError.code === geoError.PERMISSION_DENIED) {
            reject(
              new Error(
                'Location permission was denied. Please allow location access in your browser settings and try again.',
              ),
            )
          } else if (geoError.code === geoError.TIMEOUT) {
            reject(
              new Error(
                'Your location is taking too long to load. Please try again.',
              ),
            )
          } else {
            reject(
              new Error(
                'We could not determine your location. Please turn on your device location and try again.',
              ),
            )
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0,
        },
      )
    })
  }

  const submitAttendance = async () => {
    if (!session || session.status !== 'open' || submitting) return

    setError('')

    if (!values.fullName.trim()) {
      setError('Please enter your full name.')
      return
    }

    setSubmitting(true)

    try {
      let studentLocation: StudentLocation | null = null

      if (session.locationVerificationEnabled) {
        setLocating(true)

        try {
          studentLocation = await getStudentLocation()
        } finally {
          setLocating(false)
        }
      }

      const { data, error: invokeError } = await supabase.functions.invoke(
        'submit-attendance',
        {
          body: {
            publicId,
            ...values,
            ...(studentLocation
              ? {
                  latitude: studentLocation.latitude,
                  longitude: studentLocation.longitude,
                  accuracy: studentLocation.accuracy,
                }
              : {}),
          },
        },
      )

      let responseData = data

      if (invokeError) {
        const response = (
          invokeError as { context?: Response }
        ).context

        if (response instanceof Response) {
          responseData = await response.clone().json().catch(() => null)
        }
      }

      if (invokeError || !responseData?.success) {
        const code = responseData?.code
        const message = responseData?.error || ''

        if (code === 'LOCATION_OUTSIDE_RADIUS') {
          throw new Error(
            'You appear to be outside the permitted classroom area. Please move closer to your classroom and try again.',
          )
        }

        if (code === 'LOCATION_REQUIRED') {
          throw new Error(
            'Location verification is required. Please enable location access and try again.',
          )
        }

        if (message.toLowerCase().includes('matric')) {
          throw new Error(
            'This matric number has already been used. Please check your matric number.',
          )
        }

        if (message.toLowerCase().includes('registration')) {
          throw new Error(
            'This registration number has already been used. Please check your registration number.',
          )
        }

        throw new Error(
          message || 'Could not submit attendance. Please try again.',
        )
      }

      setSuccess(true)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setLocating(false)
      setSubmitting(false)
    }
  }

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-50'

  const fields: {
    key: keyof StudentFields
    valueKey: keyof typeof values
    label: string
  }[] = [
    { key: 'fullName', valueKey: 'fullName', label: 'Full name' },
    { key: 'matricNumber', valueKey: 'matricNumber', label: 'Matric number' },
    {
      key: 'registrationNumber',
      valueKey: 'registrationNumber',
      label: 'Registration number',
    },
    { key: 'department', valueKey: 'department', label: 'Department' },
  ]

  return (
    <div className="app-shell flex h-dvh flex-col overflow-hidden bg-[#F8FAFC]">
      <header className="z-10 flex shrink-0 items-center border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto w-full max-w-md">
          <LogoLockup markSize={34} />
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-8 sm:py-10">
        <div className="mx-auto max-w-md pb-8">
          {loading ? (
            <div className="py-16 text-center">
              <LoaderCircle
                className="mx-auto animate-spin text-blue-600"
                size={28}
              />
              <p className="mt-3 text-sm text-slate-500">
                Loading attendance...
              </p>
            </div>
          ) : error && !session ? (
            <div
              ref={errorRef}
              className="rounded-2xl border border-red-200 bg-white p-6 text-center"
            >
              <AlertCircle className="mx-auto text-red-500" size={28} />
              <p className="mt-3 text-sm text-red-600">{error}</p>
            </div>
          ) : success ? (
            <section className="rounded-2xl border border-green-200 bg-white p-7 text-center shadow-sm">
              <CheckCircle2 className="mx-auto text-green-600" size={42} />
              <h2 className="mt-4 text-xl font-bold text-slate-900">
                Attendance recorded!
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Your attendance for {session?.courseName} has been submitted successfully.
              </p>
            </section>
          ) : session?.status === 'upcoming' ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50">
                <LoaderCircle
                  className="animate-spin text-blue-600"
                  size={26}
                />
              </div>
              <h2 className="mt-4 text-xl font-bold text-slate-900">
                Attendance hasn't opened yet
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                This page will automatically update when your lecturer's scheduled opening time arrives.
              </p>
              <p className="mt-4 text-xs font-medium text-blue-600">
                Waiting for attendance to open...
              </p>
            </section>
          ) : session?.status === 'closed' ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
                <AlertCircle className="text-slate-500" size={26} />
              </div>
              <h2 className="mt-4 text-xl font-bold text-slate-900">
                Attendance is closed
              </h2>
              <p className="mt-2 text-sm text-slate-500">
                This attendance session is no longer accepting submissions.
              </p>
            </section>
          ) : session ? (
            <>
              <section className="mb-6">
                <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-blue-600">
                  Student attendance
                </p>
                <h2 className="text-2xl font-bold text-slate-900">
                  {session.courseName}
                </h2>
                <p className="mt-2 text-sm text-slate-500">
                  Enter your details below to mark your attendance.
                </p>
              </section>

              {session.locationVerificationEnabled && (
                <section className="mb-5 flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600">
                    <MapPin size={20} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-800">
                      Classroom location verification
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      You must be within {session.locationRadiusMeters || 100} metres of the classroom to submit attendance. Your location is checked during submission and is not saved as part of your attendance record.
                    </p>
                  </div>
                </section>
              )}

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="space-y-5">
                  {fields
                    .filter(({ key }) => session.requiredFields?.[key])
                    .map(({ key, valueKey, label }) => (
                      <div key={key}>
                        <label className="mb-2 block text-sm font-medium text-slate-700">
                          {label}
                          <span className="ml-1 text-red-500">*</span>
                        </label>
                        <input
                          value={values[valueKey]}
                          onChange={(e) =>
                            updateField(valueKey, e.target.value)
                          }
                          placeholder={`Enter your ${label.toLowerCase()}`}
                          maxLength={
                            key === 'fullName' || key === 'department'
                              ? 120
                              : 60
                          }
                          className={inputClass}
                        />
                      </div>
                    ))}
                </div>

                {error && (
                  <div
                    ref={errorRef}
                    className="mt-5 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700"
                  >
                    <AlertCircle size={17} className="mt-0.5 shrink-0" />
                    <p>{error}</p>
                  </div>
                )}
              </section>

              {session.locationVerificationEnabled && (
                <div className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <ShieldCheck size={15} />
                  <span>Location is used only to verify classroom proximity.</span>
                </div>
              )}
            </>
          ) : null}
        </div>
      </main>

      <footer className="z-10 shrink-0 border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-md">
          {session?.status === 'open' && !success && !loading && (
            <button
              type="button"
              onClick={() => void submitAttendance()}
              disabled={submitting}
              className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <LoaderCircle size={18} className="animate-spin" />
                  {locating ? 'Verifying location...' : 'Submitting...'}
                </>
              ) : (
                'Submit attendance'
              )}
            </button>
          )}

          <p className="text-center text-xs text-slate-400">
            © 2026 Attendly · A{' '}
            <span className="font-semibold text-slate-600">JML.DEV</span>{' '}
            Product
          </p>
        </div>
      </footer>
    </div>
  )
}

export default StudentAttendance