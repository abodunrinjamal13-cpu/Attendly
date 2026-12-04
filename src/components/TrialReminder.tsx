import { useEffect, useState } from 'react'
import { Clock3, X } from 'lucide-react'

type TrialReminderProps = {
  userId: string
  trialEndsAt: string
  onViewPlans: () => void
}

function getLocalDayKey() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getRemainingTime(endDate: string, now: number) {
  const difference = Math.max(0, new Date(endDate).getTime() - now)
  const totalMinutes = Math.floor(difference / 60000)

  return {
    days: Math.floor(totalMinutes / 1440),
    hours: Math.floor((totalMinutes % 1440) / 60),
    minutes: totalMinutes % 60,
    expired: difference <= 0,
  }
}

export default function TrialReminder({
  userId,
  trialEndsAt,
  onViewPlans,
}: TrialReminderProps) {
  const [visible, setVisible] = useState(false)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const storageKey = `attendly-trial-reminder:${userId}:${getLocalDayKey()}`

    try {
      if (localStorage.getItem(storageKey)) return
      localStorage.setItem(storageKey, 'shown')
      setVisible(true)
    } catch {
      // If browser storage is unavailable, still show the reminder this visit.
      setVisible(true)
    }
  }, [userId])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  const remaining = getRemainingTime(trialEndsAt, now)

  if (!visible || remaining.expired) return null

  const finalDay = remaining.days === 0

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#101828]/60 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setVisible(false)
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="trial-reminder-title"
        className="relative w-full max-w-md overflow-hidden rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
      >
        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="Close reminder"
          className="absolute right-4 top-4 rounded-full p-2 text-[#667085] transition hover:bg-[#F2F4F7]"
        >
          <X size={19} />
        </button>

        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF3FD] text-[#2563EB]">
          <Clock3 size={23} />
        </div>

        <p className="mt-5 text-xs font-bold uppercase tracking-[0.15em] text-[#2563EB]">
          Attendly Premium
        </p>

        <h2
          id="trial-reminder-title"
          className="mt-2 text-2xl font-bold tracking-tight text-[#172033]"
        >
          {finalDay ? 'Your trial ends today' : 'Your free trial is active'}
        </h2>

        <p className="mt-2 text-sm leading-6 text-[#667085]">
          {finalDay
            ? 'This is your final day to enjoy all Premium learning features.'
            : 'Make the most of your Premium experience while your trial is active.'}
        </p>

        <div className="mt-6 grid grid-cols-3 gap-3">
          {[
            { value: remaining.days, label: 'Days' },
            { value: remaining.hours, label: 'Hours' },
            { value: remaining.minutes, label: 'Minutes' },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-2xl bg-[#F6F8FB] px-3 py-4 text-center"
            >
              <p className="text-2xl font-bold tabular-nums text-[#172033]">
                {String(item.value).padStart(2, '0')}
              </p>
              <p className="mt-1 text-xs font-medium text-[#667085]">
                {item.label}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-6 rounded-2xl bg-[#F6F8FB] p-4">
          <p className="text-sm font-semibold text-[#172033]">
            Keep learning without interruption
          </p>
          <p className="mt-1 text-xs leading-5 text-[#667085]">
            Explore StudyMate, Lecture Notes and the other Premium tools.
            Attendance remains free.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setVisible(false)
            onViewPlans()
          }}
          className="mt-6 w-full rounded-xl bg-[#2563EB] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#1D4ED8]"
        >
          View Premium plans
        </button>

        <button
          type="button"
          onClick={() => setVisible(false)}
          className="mt-3 w-full rounded-xl px-5 py-3 text-sm font-semibold text-[#667085] transition hover:bg-[#F6F8FB]"
        >
          Maybe later
        </button>

        <p className="mt-4 text-center text-xs text-[#98A2B3]">
          No automatic charges during your free trial.
        </p>
      </section>
    </div>
  )
}
