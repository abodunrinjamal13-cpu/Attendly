
import { useEffect, useRef, useState } from 'react'
import {
  Clock3,
  CalendarDays,
  ArrowRight,
  Timer,
  Check,
  Copy,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  BookOpen,
  Users,
  ShieldCheck,
  Sparkles,
  MapPin,
  Crosshair,
} from 'lucide-react'
import { supabase } from './lib/supabase'

type FieldKey =
  | 'fullName'
  | 'matricNumber'
  | 'registrationNumber'
  | 'department'

type ClosingMode = 'duration' | 'manual'

type ScrollTarget =
  | 'course'
  | 'fields'
  | 'schedule'
  | 'location'
  | 'error'
  | ''

type CreatedSession = {
  publicId: string
  courseName: string
  managementToken: string
}

type ClassroomLocation = {
  latitude: number
  longitude: number
  accuracy: number
}

function App() {
  const [course, setCourse] = useState('')

  const [fields, setFields] = useState<Record<FieldKey, boolean>>({
    fullName: true,
    matricNumber: false,
    registrationNumber: false,
    department: false,
  })

  const [retention, setRetention] = useState('48')
  const [startDate, setStartDate] = useState('')
  const [startTime, setStartTime] = useState('10:00')

  const [closingMode, setClosingMode] =
    useState<ClosingMode>('duration')
  const [durationMinutes, setDurationMinutes] = useState('60')

  const [locationVerificationEnabled, setLocationVerificationEnabled] =
    useState(false)

  const [classroomLocation, setClassroomLocation] =
    useState<ClassroomLocation | null>(null)

  const [locationRadiusMeters, setLocationRadiusMeters] = useState(100)
  const [capturingLocation, setCapturingLocation] = useState(false)

  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [errorTarget, setErrorTarget] = useState<ScrollTarget>('')
  const [createdSession, setCreatedSession] =
    useState<CreatedSession | null>(null)
  const [copied, setCopied] = useState('')

  const courseRef = useRef<HTMLElement>(null)
  const fieldsRef = useRef<HTMLElement>(null)
  const scheduleRef = useRef<HTMLElement>(null)
  const locationRef = useRef<HTMLElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const successRef = useRef<HTMLElement>(null)

  const fieldOptions: {
    key: FieldKey
    label: string
    description: string
  }[] = [
    {
      key: 'fullName',
      label: 'Full name',
      description: 'Student’s first and last name',
    },
    {
      key: 'matricNumber',
      label: 'Matric number',
      description: 'University matriculation number',
    },
    {
      key: 'registrationNumber',
      label: 'Registration number',
      description: 'Student registration ID',
    },
    {
      key: 'department',
      label: 'Department',
      description: 'Student’s academic department',
    },
  ]

  const durationOptions = [
    { label: '15 minutes', value: '15' },
    { label: '30 minutes', value: '30' },
    { label: '1 hour', value: '60' },
    { label: '2 hours', value: '120' },
    { label: '3 hours', value: '180' },
  ]

  const radiusOptions = [50, 100, 200, 500]

  const studentLink = createdSession
    ? `${window.location.origin}/attendance/${createdSession.publicId}`
    : ''

  const managementLink = createdSession
    ? `${window.location.origin}/manage/${createdSession.managementToken}`
    : ''

  const showError = (message: string, target: ScrollTarget = 'error') => {
    setErrorMessage(message)
    setErrorTarget(target)
  }

  useEffect(() => {
    if (!errorMessage) return

    const targets: Record<ScrollTarget, HTMLElement | null> = {
      course: courseRef.current,
      fields: fieldsRef.current,
      schedule: scheduleRef.current,
      location: locationRef.current,
      error: errorRef.current,
      '': errorRef.current,
    }

    targets[errorTarget]?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }, [errorMessage, errorTarget])

  useEffect(() => {
    if (!createdSession) return

    successRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }, [createdSession])

  const toggleField = (field: FieldKey) => {
    setFields((prev) => ({
      ...prev,
      [field]: !prev[field],
    }))
  }

  const captureClassroomLocation = () => {
    setErrorMessage('')
    setErrorTarget('')

    if (!navigator.geolocation) {
      showError(
        'Your browser does not support location services.',
        'location',
      )
      return
    }

    setCapturingLocation(true)

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setClassroomLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        })

        setCapturingLocation(false)
      },
      (error) => {
        setCapturingLocation(false)

        const messages: Record<number, string> = {
          1: 'Location permission was denied. Please allow location access in your browser.',
          2: 'Your location could not be determined. Try moving near a window and capture again.',
          3: 'Location request timed out. Please try again.',
        }

        showError(
          messages[error.code] ||
            'Could not capture your classroom location. Please try again.',
          'location',
        )
      },
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0,
      },
    )
  }

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
      window.setTimeout(() => setCopied(''), 2000)
    } catch {
      showError('Could not copy to clipboard. Please copy it manually.')
    }
  }

  const createAttendance = async () => {
    setErrorMessage('')
    setErrorTarget('')
    setCreatedSession(null)

    if (!course.trim()) {
      showError('Please enter a course title.', 'course')
      return
    }

    if (!Object.values(fields).some(Boolean)) {
      showError(
        'Select at least one student information field.',
        'fields',
      )
      return
    }

    if (!startDate || !startTime) {
      showError(
        'Please select when attendance should open.',
        'schedule',
      )
      return
    }

    // Interpret the selected date and time in the lecturer's local timezone.
    // The resulting ISO timestamp represents that exact moment globally.
    const normalizedTime =
  startTime.length === 5 ? `${startTime}:00` : startTime

const start = new Date(`${startDate}T${normalizedTime}`)

    if (Number.isNaN(start.getTime())) {
      showError(
        'Please enter a valid opening date and time.',
        'schedule',
      )
      return
    }

    if (start.getTime() <= Date.now()) {
      showError(
        'Opening time has already passed. Please choose a later time.',
        'schedule',
      )
      return
    }

    if (locationVerificationEnabled && !classroomLocation) {
      showError(
        'Please capture your classroom location before creating attendance.',
        'location',
      )
      return
    }

    setLoading(true)

    try {
      const { data, error } = await supabase.functions.invoke(
        'create-attendance',
        {
          body: {
            courseName: course.trim(),
            requiredFields: fields,

            // Exact scheduled opening instant.
            opensAt: start.toISOString(),

            closingMode,
            durationMinutes:
              closingMode === 'duration'
                ? Number(durationMinutes)
                : null,
            retentionHours: Number(retention),

            locationVerificationEnabled,
            classroomLatitude: locationVerificationEnabled
              ? classroomLocation?.latitude
              : null,
            classroomLongitude: locationVerificationEnabled
              ? classroomLocation?.longitude
              : null,
            locationRadiusMeters: locationVerificationEnabled
              ? locationRadiusMeters
              : null,
          },
        },
      )

      if (error) {
        throw error
      }

      if (!data?.success || !data?.session || !data?.managementToken) {
        throw new Error(data?.error || 'Could not create attendance.')
      }

      setCreatedSession({
        publicId: data.session.public_id,
        courseName: data.session.course_name,
        managementToken: data.managementToken,
      })
    } catch (error) {
      console.error('Attendance creation error:', error)

      showError(
        error instanceof Error
          ? error.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }

  const inputClass =
    'w-full min-w-0 rounded-xl border border-[#E2E7F0] bg-white px-3.5 py-3 text-sm text-[#182338] outline-none transition placeholder:text-[#A3ADBD] hover:border-[#CBD4E3] focus:border-[#2563EB] focus:ring-4 focus:ring-[#2563EB]/10'

  const cardClass =
    'rounded-2xl border border-[#E8ECF3] bg-white p-5 shadow-[0_2px_12px_rgba(24,35,56,0.025)] sm:p-6'

  const stepLabelClass =
    'text-[10px] font-bold uppercase tracking-[0.16em] text-[#2563EB]'

  const sectionTitleClass =
    'text-[16px] font-semibold tracking-[-0.02em] text-[#172238]'

  const focusRing =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-2'

  return (
    <div className="flex min-h-full flex-col bg-[#F7F8FA] text-[#1A2233]">
      <div className="mx-auto w-full max-w-[780px] flex-1 px-4 pb-8 pt-7 sm:px-7 sm:pt-9">

        {/* Page introduction */}
        <section className="mb-8">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#DCE7FC] bg-[#EDF3FF] px-3 py-1.5">
            <Sparkles size={13} className="text-[#2563EB]" />
            <span className="text-[11px] font-semibold tracking-wide text-[#2455B8]">
              LECTURER WORKSPACE
            </span>
          </div>

          <h1 className="text-[29px] font-bold tracking-[-0.045em] text-[#172238] sm:text-[34px]">
            Create attendance
          </h1>

          <p className="mt-2 max-w-[480px] text-[13.5px] leading-6 text-[#748096] sm:text-sm">
            Set up your class, choose what students provide, and generate
            your attendance link. It only takes a moment.
          </p>

          <div className="mt-6 grid grid-cols-4 gap-2">
            {[
              { number: '01', label: 'Course' },
              { number: '02', label: 'Students' },
              { number: '03', label: 'Schedule' },
              { number: '04', label: 'Finish' },
            ].map((step, index) => (
              <div key={step.number} className="min-w-0">
                <div
                  className={`mb-2 h-[3px] rounded-full ${
                    index === 0
                      ? 'bg-[#2563EB]'
                      : 'bg-[#E3E8F0]'
                  }`}
                />
                <p className="text-[10px] font-semibold text-[#8993A5]">
                  {step.number}
                  <span className="ml-1.5 font-medium text-[#6F7B90]">
                    {step.label}
                  </span>
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Success message and generated links */}
        {createdSession && (
          <section
            ref={successRef}
            className="mb-6 scroll-mt-5 overflow-hidden rounded-2xl border border-[#CDEBDD] bg-white shadow-[0_4px_24px_rgba(20,100,65,0.06)]"
          >
            <div className="flex items-center gap-3 border-b border-[#E3F2E9] bg-[#F0FAF4] px-5 py-4 sm:px-6">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DDF4E6] text-[#16834A]">
                <CheckCircle2 size={21} />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#176C40]">
                  Attendance created successfully
                </h2>
                <p className="mt-0.5 text-xs text-[#57866C]">
                  Your session is ready to be shared.
                </p>
              </div>
            </div>

            <div className="space-y-6 p-5 sm:p-6">
              <p className="text-sm leading-6 text-[#66748A]">
                Your attendance session for{' '}
                <strong className="font-semibold text-[#24324A]">
                  {createdSession.courseName}
                </strong>{' '}
                is ready. Share the student link with your class.
              </p>

              {/* Student link */}
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="text-[10px] font-bold uppercase tracking-[0.13em] text-[#68768D]">
                    Student attendance link
                  </label>
                  <span className="rounded-md bg-[#EAF3FF] px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-[#2563EB]">
                    Share this
                  </span>
                </div>

                <div className="flex items-center gap-2 rounded-xl border border-[#E5EAF2] bg-[#F8FAFD] p-2">
                  <code className="min-w-0 flex-1 break-all px-2 text-[11px] leading-5 text-[#52627A]">
                    {studentLink}
                  </code>

                  <button
                    type="button"
                    onClick={() => void copyText(studentLink, 'student')}
                    aria-label="Copy student attendance link"
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition ${
                      copied === 'student'
                        ? 'bg-[#E5F6EC] text-[#16834A]'
                        : 'bg-white text-[#52627A] shadow-sm hover:bg-[#EDF3FF] hover:text-[#2563EB]'
                    } ${focusRing}`}
                  >
                    {copied === 'student' ? (
                      <Check size={17} />
                    ) : (
                      <Copy size={17} />
                    )}
                  </button>
                </div>

                <a
                  href={studentLink}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:text-[#1747B8]"
                >
                  Open student page <ExternalLink size={13} />
                </a>
              </div>

              {/* Management link */}
              <div className="rounded-xl border border-[#F0E5CA] bg-[#FFFCF5] p-4">
                <div className="mb-2 flex items-center gap-2">
                  <ShieldCheck size={15} className="text-[#A87924]" />
                  <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#8C6A2C]">
                    Private lecturer management link
                  </label>
                </div>

                <div className="flex items-center gap-2 rounded-lg border border-[#F0E7D5] bg-white p-2">
                  <code className="min-w-0 flex-1 break-all px-2 text-[11px] leading-5 text-[#766648]">
                    {managementLink}
                  </code>

                  <button
                    type="button"
                    onClick={() => void copyText(managementLink, 'management')}
                    aria-label="Copy management link"
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition ${
                      copied === 'management'
                        ? 'bg-[#E5F6EC] text-[#16834A]'
                        : 'bg-[#FFF9ED] text-[#98712C] hover:bg-[#F8EDD7]'
                    } ${focusRing}`}
                  >
                    {copied === 'management' ? (
                      <Check size={17} />
                    ) : (
                      <Copy size={17} />
                    )}
                  </button>
                </div>

                <a
                  href={managementLink}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#96702E] hover:text-[#74521C]"
                >
                  Open management page <ExternalLink size={13} />
                </a>

                <p className="mt-3 text-xs leading-5 text-[#927541]">
                  Keep this link private. Anyone with it may be able to
                  manage this attendance session.
                </p>
              </div>

              <div className="rounded-xl bg-[#F0F5FF] px-4 py-3 text-xs leading-5 text-[#365B9D]">
                Share the student link with your class. Keep the management
                link to yourself.
              </div>
            </div>
          </section>
        )}

        {/* Error message */}
        {errorMessage && (
          <div
            ref={errorRef}
            role="alert"
            className="mb-5 flex scroll-mt-5 items-start gap-3 rounded-xl border border-[#F4D3D3] bg-[#FFF5F5] p-4 text-sm text-[#B33B3B]"
          >
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            <p className="leading-5">{errorMessage}</p>
          </div>
        )}

        <div className="space-y-5">

          {/* Step 1: Course details */}
          <section
            ref={courseRef}
            aria-labelledby="course-heading"
            className={`${cardClass} scroll-mt-5`}
          >
            <div className="mb-5 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF3FF] text-[#2563EB]">
                <BookOpen size={19} />
              </div>

              <div className="min-w-0">
                <p className={stepLabelClass}>STEP 01</p>
                <h2 id="course-heading" className={`${sectionTitleClass} mt-1`}>
                  Course details
                </h2>
                <p className="mt-1 text-xs leading-5 text-[#8791A2]">
                  Tell us which class this attendance is for.
                </p>
              </div>
            </div>

            <label
              htmlFor="course-name"
              className="mb-2 block text-xs font-semibold text-[#526078]"
            >
              Course name
            </label>

            <input
              id="course-name"
              value={course}
              onChange={(e) => setCourse(e.target.value)}
              placeholder="e.g. CSC 101 - Introduction to Computing"
              maxLength={120}
              className={inputClass}
            />

            <p className="mt-2 text-[11px] text-[#9AA4B4]">
              Use the course title students will recognise.
            </p>
          </section>

          {/* Step 2: Student information */}
          <section
            ref={fieldsRef}
            aria-labelledby="fields-heading"
            className={`${cardClass} scroll-mt-5`}
          >
            <div className="mb-5 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF3FF] text-[#2563EB]">
                <Users size={19} />
              </div>

              <div className="min-w-0">
                <p className={stepLabelClass}>STEP 02</p>
                <h2 id="fields-heading" className={`${sectionTitleClass} mt-1`}>
                  Student information
                </h2>
                <p className="mt-1 text-xs leading-5 text-[#8791A2]">
                  Choose the details students must provide when signing in.
                </p>
              </div>
            </div>

            <div className="divide-y divide-[#EEF1F5]">
              {fieldOptions.map(({ key, label, description }) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-[#344157]">
                        {label}
                      </span>

                      {key === 'fullName' && (
                        <span className="rounded-md bg-[#EDF3FF] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#2563EB]">
                          Default
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-[11px] leading-5 text-[#929CAD]">
                      {description}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-label={`Require ${label}`}
                    aria-checked={fields[key]}
                    onClick={() => toggleField(key)}
                    className={`flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 ${focusRing} ${
                      fields[key] ? 'bg-[#2563EB]' : 'bg-[#DCE2EA]'
                    }`}
                  >
                    <span
                      className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                        fields[key] ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>

            <div className="mt-5 rounded-xl bg-[#F7F9FC] px-3.5 py-3">
              <p className="text-[11px] leading-5 text-[#7D899D]">
                Only the information you enable will be requested from
                students.
              </p>
            </div>
          </section>

          {/* Step 3: Classroom location verification */}
          <section
            ref={locationRef}
            aria-labelledby="location-heading"
            className={`${cardClass} scroll-mt-5`}
          >
            <div className="mb-5 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF3FF] text-[#2563EB]">
                <MapPin size={19} />
              </div>

              <div className="min-w-0 flex-1">
                <p className={stepLabelClass}>OPTIONAL SECURITY</p>
                <h2
                  id="location-heading"
                  className={`${sectionTitleClass} mt-1`}
                >
                  Classroom verification
                </h2>
                <p className="mt-1 text-xs leading-5 text-[#8791A2]">
                  Restrict attendance to students physically near your
                  classroom.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-xl bg-[#F7F9FC] p-4">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[#344157]">
                  Require classroom location
                </p>
                <p className="mt-1 text-[11px] leading-5 text-[#8994A6]">
                  Students must be within your selected distance to sign in.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-label="Enable classroom location verification"
                aria-checked={locationVerificationEnabled}
                onClick={() => {
                  setLocationVerificationEnabled((previous) => !previous)
                  setClassroomLocation(null)
                  setErrorMessage('')
                  setErrorTarget('')
                }}
                className={`flex h-[26px] w-[46px] shrink-0 items-center rounded-full p-[3px] transition-colors duration-200 ${focusRing} ${
                  locationVerificationEnabled
                    ? 'bg-[#2563EB]'
                    : 'bg-[#DCE2EA]'
                }`}
              >
                <span
                  className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    locationVerificationEnabled
                      ? 'translate-x-5'
                      : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {locationVerificationEnabled && (
              <div className="mt-5 space-y-5">
                <div>
                  <h3 className="mb-1 text-xs font-semibold text-[#526078]">
                    Allowed distance from classroom
                  </h3>
                  <p className="mb-3 text-[11px] leading-5 text-[#929CAD]">
                    Students outside this distance will not be able to
                    submit attendance.
                  </p>

                  <div className="grid grid-cols-4 gap-2">
                    {radiusOptions.map((radius) => (
                      <button
                        key={radius}
                        type="button"
                        onClick={() => setLocationRadiusMeters(radius)}
                        aria-pressed={locationRadiusMeters === radius}
                        className={`rounded-xl border px-2 py-3 text-center transition ${focusRing} ${
                          locationRadiusMeters === radius
                            ? 'border-[#7EA7F5] bg-[#F1F6FF] text-[#2457B8]'
                            : 'border-[#E6EAF0] bg-white text-[#68758A] hover:border-[#CBD6E7]'
                        }`}
                      >
                        <span className="block text-sm font-bold">
                          {radius}m
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#E5EAF2] bg-white p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EDF3FF] text-[#2563EB]">
                      <Crosshair size={18} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-[#344157]">
                        Capture classroom location
                      </p>
                      <p className="mt-1 text-[11px] leading-5 text-[#8994A6]">
                        Stand in your classroom before capturing. Attendly
                        will use your current GPS position as the classroom
                        reference.
                      </p>
                    </div>
                  </div>

                  {classroomLocation ? (
                    <div className="mt-4 rounded-xl border border-[#CDEBDD] bg-[#F0FAF4] p-3.5">
                      <div className="flex items-center gap-2">
                        <CheckCircle2
                          size={17}
                          className="shrink-0 text-[#16834A]"
                        />
                        <p className="text-xs font-semibold text-[#176C40]">
                          Classroom location captured
                        </p>
                      </div>

                      <p className="mt-2 text-[11px] leading-5 text-[#57866C]">
                        GPS accuracy: approximately{' '}
                        {Math.round(classroomLocation.accuracy)} metres.
                      </p>

                      {classroomLocation.accuracy > 100 && (
                        <p className="mt-2 text-[11px] leading-5 text-[#A87924]">
                          Accuracy is relatively low. Consider capturing
                          again from a location with a clearer GPS signal.
                        </p>
                      )}

                      <button
                        type="button"
                        onClick={captureClassroomLocation}
                        disabled={capturingLocation}
                        className="mt-3 text-xs font-semibold text-[#2563EB] hover:text-[#1747B8] disabled:opacity-50"
                      >
                        {capturingLocation
                          ? 'Capturing location...'
                          : 'Capture again'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={captureClassroomLocation}
                      disabled={capturingLocation}
                      className={`mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-[#DCE7FC] bg-[#EDF3FF] px-4 py-3 text-xs font-semibold text-[#2563EB] transition hover:bg-[#E2EDFF] disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`}
                    >
                      {capturingLocation ? (
                        <>
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#2563EB]/30 border-t-[#2563EB]" />
                          Capturing location...
                        </>
                      ) : (
                        <>
                          <Crosshair size={16} />
                          Capture classroom location
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="rounded-xl bg-[#F7F9FC] px-3.5 py-3">
                  <p className="text-[11px] leading-5 text-[#7D899D]">
                    Location verification is checked when students submit.
                    Student GPS coordinates are used for verification and
                    are not saved as attendance records.
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Step 4: Schedule */}
          <section
            ref={scheduleRef}
            aria-labelledby="schedule-heading"
            className={`${cardClass} scroll-mt-5`}
          >
            <div className="mb-5 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF3FF] text-[#2563EB]">
                <CalendarDays size={19} />
              </div>

              <div className="min-w-0">
                <p className={stepLabelClass}>STEP 03</p>
                <h2 id="schedule-heading" className={`${sectionTitleClass} mt-1`}>
                  Attendance schedule
                </h2>
                <p className="mt-1 text-xs leading-5 text-[#8791A2]">
                  Decide exactly when students can start signing in.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label
                  htmlFor="opening-date"
                  className="mb-2 block text-xs font-semibold text-[#526078]"
                >
                  Opening date
                </label>
                <input
                  id="opening-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="opening-time"
                  className="mb-2 block text-xs font-semibold text-[#526078]"
                >
                  Opening time
                </label>
                <input
                  id="opening-time"
                  type="time"
                  step="1"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="mt-4 rounded-xl bg-[#F0F5FF] px-4 py-3">
              <div className="flex items-start gap-2.5">
                <Clock3
                  size={16}
                  className="mt-0.5 shrink-0 text-[#2563EB]"
                />
                <p className="text-[11px] leading-5 text-[#46649A]">
                  Attendance becomes available at the exact scheduled
                  opening time. The server checks the opening timestamp,
                  not a browser countdown.
                </p>
              </div>
            </div>

            <div className="my-6 border-t border-[#EEF1F5]" />

            <h3 className="mb-1 text-sm font-semibold text-[#344157]">
              When should attendance close?
            </h3>
            <p className="mb-4 text-xs text-[#929CAD]">
              Choose how you want to control the session.
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setClosingMode('duration')}
                aria-pressed={closingMode === 'duration'}
                className={`rounded-xl border p-4 text-left transition ${focusRing} ${
                  closingMode === 'duration'
                    ? 'border-[#7EA7F5] bg-[#F1F6FF] shadow-[0_0_0_2px_rgba(37,99,235,0.06)]'
                    : 'border-[#E6EAF0] bg-white hover:border-[#CBD6E7]'
                }`}
              >
                <div className="mb-3 flex items-center justify-between">
                  <Timer
                    size={19}
                    className={
                      closingMode === 'duration'
                        ? 'text-[#2563EB]'
                        : 'text-[#8995A8]'
                    }
                  />
                  <span
                    className={`flex h-[17px] w-[17px] items-center justify-center rounded-full border ${
                      closingMode === 'duration'
                        ? 'border-[#2563EB] bg-[#2563EB]'
                        : 'border-[#CBD2DE]'
                    }`}
                  >
                    {closingMode === 'duration' && (
                      <Check size={11} className="text-white" />
                    )}
                  </span>
                </div>
                <span className="block text-[13px] font-semibold text-[#344157]">
                  Set duration
                </span>
                <span className="mt-1 block text-[11px] leading-5 text-[#8994A6]">
                  Automatically close after a set time.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setClosingMode('manual')}
                aria-pressed={closingMode === 'manual'}
                className={`rounded-xl border p-4 text-left transition ${focusRing} ${
                  closingMode === 'manual'
                    ? 'border-[#7EA7F5] bg-[#F1F6FF] shadow-[0_0_0_2px_rgba(37,99,235,0.06)]'
                    : 'border-[#E6EAF0] bg-white hover:border-[#CBD6E7]'
                }`}
              >
                <div className="mb-3 flex items-center justify-between">
                  <Clock3
                    size={19}
                    className={
                      closingMode === 'manual'
                        ? 'text-[#2563EB]'
                        : 'text-[#8995A8]'
                    }
                  />
                  <span
                    className={`flex h-[17px] w-[17px] items-center justify-center rounded-full border ${
                      closingMode === 'manual'
                        ? 'border-[#2563EB] bg-[#2563EB]'
                        : 'border-[#CBD2DE]'
                    }`}
                  >
                    {closingMode === 'manual' && (
                      <Check size={11} className="text-white" />
                    )}
                  </span>
                </div>
                <span className="block text-[13px] font-semibold text-[#344157]">
                  Close manually
                </span>
                <span className="mt-1 block text-[11px] leading-5 text-[#8994A6]">
                  You decide when to close the session.
                </span>
              </button>
            </div>

            {closingMode === 'duration' && (
              <div className="mt-5 rounded-xl bg-[#F7F9FC] p-4">
                <label
                  htmlFor="attendance-duration"
                  className="mb-2 block text-xs font-semibold text-[#526078]"
                >
                  Attendance duration
                </label>

                <select
                  id="attendance-duration"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className={inputClass}
                >
                  {durationOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>

                <p className="mt-2 text-[11px] leading-5 text-[#8994A6]">
                  Attendance will close automatically after this duration.
                </p>
              </div>
            )}

            {closingMode === 'manual' && (
              <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-[#F0F5FF] p-4">
                <Clock3 size={16} className="mt-0.5 shrink-0 text-[#2563EB]" />
                <p className="text-xs leading-5 text-[#46649A]">
                  Attendance will remain open until you close it from your
                  private management page.
                </p>
              </div>
            )}
          </section>

          {/* Step 5: Data retention */}
          <section className={cardClass}>
            <div className="mb-5 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF3FF] text-[#2563EB]">
                <ShieldCheck size={19} />
              </div>

              <div className="min-w-0">
                <p className={stepLabelClass}>STEP 05</p>
                <h2 className={`${sectionTitleClass} mt-1`}>
                  Data retention
                </h2>
                <p className="mt-1 text-xs leading-5 text-[#8791A2]">
                  Choose how long records remain after attendance closes.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {['24', '48'].map((hours) => (
                <button
                  key={hours}
                  type="button"
                  onClick={() => setRetention(hours)}
                  aria-pressed={retention === hours}
                  className={`flex min-h-[62px] items-center justify-between rounded-xl border px-4 text-sm font-semibold transition ${focusRing} ${
                    retention === hours
                      ? 'border-[#7EA7F5] bg-[#F1F6FF] text-[#2457B8]'
                      : 'border-[#E6EAF0] bg-white text-[#68758A] hover:border-[#CBD6E7]'
                  }`}
                >
                  <span>{hours} hours</span>
                  {retention === hours && (
                    <Check size={17} className="text-[#2563EB]" />
                  )}
                </button>
              ))}
            </div>
          </section>

          <div className="rounded-xl border border-[#E7EBF2] bg-white/70 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={15} className="shrink-0 text-[#56866D]" />
              <p className="text-[11px] font-medium text-[#68758A]">
                No student accounts. No app installation required.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Create attendance action */}
      <div className="mx-auto w-full max-w-[780px] px-4 pb-8 sm:px-7">
        <div className="mt-5 rounded-2xl border border-[#E5EAF2] bg-white p-4 shadow-[0_2px_12px_rgba(24,35,56,0.035)] sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-5">
          <div className="mb-4 sm:mb-0">
            <p className="text-sm font-semibold text-[#344157]">
              Ready to create your session?
            </p>
            <p className="mt-1 text-xs leading-5 text-[#929CAD]">
              Your attendance links will be generated immediately.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void createAttendance()}
            disabled={loading || capturingLocation}
            className={`flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-6 py-3.5 text-sm font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.18)] transition hover:bg-[#1D4ED8] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[220px] ${focusRing}`}
          >
            {loading ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Creating attendance...
              </>
            ) : (
              <>
                Create attendance
                <ArrowRight size={17} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

export default App
