import {
  ArrowUpRight,
  ClipboardCheck,
  Sparkles,
  BookOpenText,
  Clock3,
  GraduationCap,
  ChevronRight,
} from 'lucide-react'
import type { Section } from './components/PlatformShell'
import { AnimatedLogoMark } from './components/Logo'

type HomeProps = {
  onNavigate: (section: Section) => void
}

const features = [
  {
    id: 'attendance' as const,
    title: 'Attendance',
    description: 'Create a session, share a link and collect attendance.',
    icon: ClipboardCheck,
    label: 'Open workspace',
    available: true,
  },
  {
    id: 'studymate' as const,
    title: 'StudyMate',
    description: 'Organise course materials and prepare for exams.',
    icon: Sparkles,
    label: 'Open workspace',
    available: true,
  },
  {
    id: 'lecture-notes' as const,
    title: 'Lecture Notes',
    description: 'Turn lecture recordings into clear, organised notes.',
    icon: BookOpenText,
    label: 'Open workspace',
    available: true,
  },
]

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-2'

function AttendlyMotionGraphic() {
  return (
    <div
      className="attendly-graphic pointer-events-none absolute right-[-12px] top-1 h-[150px] w-[150px] items-center justify-center opacity-25 sm:right-0 sm:top-1/2 sm:flex sm:h-[230px] sm:w-[270px] sm:-translate-y-1/2 sm:opacity-100 lg:right-8 lg:h-[260px] lg:w-[310px]"
      aria-hidden="true"
    >
      <div className="attendly-glow absolute h-36 w-36 rounded-full bg-white/25 blur-3xl sm:h-44 sm:w-44" />
      <div className="attendly-orbit attendly-orbit-one absolute h-28 w-28 rounded-full border border-white/30 sm:h-48 sm:w-48" />
      <div className="attendly-orbit attendly-orbit-two absolute h-24 w-24 rounded-full border border-white/25 sm:h-36 sm:w-36" />
      <div className="attendly-dot attendly-dot-one absolute left-[20px] top-[30px] h-2 w-2 rounded-full bg-white shadow-[0_0_18px_rgba(255,255,255,0.8)] sm:left-[35px] sm:top-[48px] sm:h-3 sm:w-3" />
      <div className="attendly-dot attendly-dot-two absolute bottom-[25px] right-[25px] h-2 w-2 rounded-full bg-blue-200 shadow-[0_0_16px_rgba(191,219,254,0.9)] sm:bottom-[43px] sm:right-[48px] sm:h-2.5 sm:w-2.5" />
      <div className="attendly-dot attendly-dot-three absolute right-[20px] top-[35px] h-1.5 w-1.5 rounded-full bg-white/90 sm:right-[39px] sm:top-[54px] sm:h-2 sm:w-2" />
      <div className="relative flex h-[76px] w-[76px] items-center justify-center rounded-[25px] border border-white/40 bg-white/20 shadow-[0_20px_60px_rgba(15,40,110,0.25)] backdrop-blur-md sm:h-24 sm:w-24 sm:rounded-[30px]">
        <div className="flex h-[58px] w-[58px] items-center justify-center rounded-[19px] bg-white shadow-lg sm:h-[68px] sm:w-[68px] sm:rounded-[22px]">
          <AnimatedLogoMark size={52} tone="color" mode="ambient" className="sm:scale-110" />
        </div>
      </div>
      <div className="attendly-float-slow absolute bottom-[18px] left-[25px] flex h-9 w-9 items-center justify-center rounded-xl border border-white/25 bg-white/15 text-white shadow-lg backdrop-blur-md sm:bottom-[25px] sm:left-[48px] sm:h-11 sm:w-11 sm:rounded-2xl">
        <ClipboardCheck size={19} strokeWidth={1.8} />
      </div>
      <div className="attendly-float-fast absolute right-[20px] top-[18px] flex h-8 w-8 items-center justify-center rounded-xl border border-white/25 bg-white/15 text-white shadow-lg backdrop-blur-md sm:right-[42px] sm:top-[35px] sm:h-10 sm:w-10">
        <Sparkles size={17} strokeWidth={1.8} />
      </div>
    </div>
  )
}

export default function Home({ onNavigate }: HomeProps) {
  const hour = new Date().getHours()
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="attendly-home mx-auto w-full max-w-[1280px] px-5 pb-12 pt-8 sm:px-8 lg:px-10 lg:pt-12">
      <style>{`
        @keyframes attendly-float-slow {
          0%, 100% { transform: translateY(0px) rotate(-5deg); }
          50% { transform: translateY(-9px) rotate(3deg); }
        }
        @keyframes attendly-float-fast {
          0%, 100% { transform: translateY(0px) rotate(4deg); }
          50% { transform: translateY(-7px) rotate(-5deg);}
        }
        @keyframes attendly-orbit {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes attendly-orbit-reverse {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        @keyframes attendly-pulse {
          0%, 100% { opacity: 0.45; transform: scale(0.92); }
          50% { opacity: 0.85; transform: scale(1.12); }
        }
        @keyframes attendly-reveal {
          from { opacity: 0; transform: translateY(14px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .attendly-home .attendly-float-slow { animation: attendly-float-slow 6s ease-in-out infinite; }
        .attendly-home .attendly-float-fast { animation: attendly-float-fast 4.5s ease-in-out infinite; }
        .attendly-home .attendly-orbit-one { animation: attendly-orbit 24s linear infinite; }
        .attendly-home .attendly-orbit-two { animation: attendly-orbit-reverse 19s linear infinite; }
        .attendly-home .attendly-glow { animation: attendly-pulse 5s ease-in-out infinite; }
        .attendly-home .attendly-dot-one { animation: attendly-pulse 3.5s ease-in-out infinite; }
        .attendly-home .attendly-dot-two { animation: attendly-pulse 4.5s ease-in-out infinite 0.5s; }
        .attendly-home .attendly-dot-three { animation: attendly-pulse 4s ease-in-out infinite 1s; }
        .attendly-home .home-intro { animation: attendly-reveal 650ms ease-out both; }
        .attendly-home .home-hero { animation: attendly-reveal 750ms ease-out 100ms both; }
        .attendly-home .home-workspace { animation: attendly-reveal 700ms ease-out 220ms both; }
        .attendly-home .home-activity { animation: attendly-reveal 700ms ease-out 340ms both; }
        .attendly-home .feature-card { transition: transform 220ms ease, border-color 220ms ease, box-shadow 220ms ease; }
        .attendly-home .feature-card:hover:not(.feature-card-disabled) {
          transform: translateY(-4px);
          border-color: #BFD0F5;
          box-shadow: 0 12px 28px rgba(37, 99, 235, 0.07);
        }
        .attendly-home .feature-card .feature-icon { transition: transform 220ms ease, background-color 220ms ease; }
        .attendly-home .feature-card:hover:not(.feature-card-disabled) .feature-icon {
          transform: scale(1.07);
          background-color: #E3ECFF;
        }
        .attendly-home .hero-button svg { transition: transform 200ms ease; }
        .attendly-home .hero-button:hover svg { transform: translate(2px, -2px); }
        @media (max-width: 639px) {
          .attendly-home .home-hero { min-height: 255px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .attendly-home *, .attendly-home *::before, .attendly-home *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            scroll-behavior: auto !important;
            transition-duration: 0.01ms !important;
          }
        }
      `}</style>

      <section className="home-intro mb-8">
        <h1 className="text-[26px] font-semibold tracking-tight text-[#1A2233] sm:text-[30px]">
          {greeting}.
        </h1>
        <p className="mt-1.5 max-w-xl text-sm leading-6 text-[#6B7486]">
          Everything you need to stay organised and make the most of your academic journey.
        </p>
      </section>

      <section className="home-hero relative isolate mb-10 overflow-hidden rounded-2xl bg-gradient-to-br from-[#2563EB] via-[#2460D9] to-[#1948B7] px-6 py-8 text-white shadow-[0_12px_35px_rgba(37,99,235,0.13)] sm:px-9 sm:py-10">
        <div className="pointer-events-none absolute -right-20 -top-28 -z-10 h-72 w-72 rounded-full bg-blue-200/20 blur-3xl" />
        <div className="pointer-events-none absolute -right-16 -top-24 -z-10 h-64 w-64 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-white/60 via-white/20 to-transparent" />
        <AttendlyMotionGraphic />
        <div className="relative z-10 max-w-2xl sm:pr-24 lg:pr-20">
          <div className="flex items-center gap-2 text-[13px] font-medium text-blue-100">
            <GraduationCap size={16} strokeWidth={1.8} />
            Your campus companion
          </div>
          <h2 className="mt-4 text-2xl font-semibold leading-tight tracking-tight sm:text-[28px]">
            Welcome to Attendly.
          </h2>
          <p className="mt-3 max-w-lg text-sm leading-6 text-blue-50/90 sm:text-[15px]">
            A simpler way to manage attendance, make learning easier and keep your academic life organised.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="hero-button mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-[13.5px] font-semibold text-[#1D4ED8] shadow-sm transition-colors hover:bg-blue-50 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#2563EB]"
          >
            Go to Attendance
            <ArrowUpRight size={16} strokeWidth={2} />
          </button>
        </div>
      </section>

      <section className="home-workspace mb-10">
        <div className="mb-4">
          <h2 className="text-base font-semibold tracking-tight text-[#1A2233]">
            Your workspace
          </h2>
          <p className="mt-1 text-sm text-[#6B7486]">
            Your tools for a more organised academic life.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon

            return (
              <article
                key={feature.id}
                className={`feature-card flex min-h-[200px] flex-col rounded-xl border bg-white p-5 sm:p-6 ${
                  feature.available
                    ? 'border-[#E3E7EE]'
                    : 'feature-card-disabled border-[#E9ECF1]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`feature-icon flex h-10 w-10 items-center justify-center rounded-lg ${
                      feature.available
                        ? 'bg-[#EEF3FD] text-[#2563EB]'
                        : 'bg-[#F3F5F8] text-[#8A93A3]'
                    }`}
                  >
                    <Icon size={19} strokeWidth={1.8} />
                  </span>
                </div>

                <h3 className="mt-5 text-[15px] font-semibold text-[#1A2233]">
                  {feature.title}
                </h3>
                <p className="mt-1.5 flex-1 text-sm leading-6 text-[#6B7486]">
                  {feature.description}
                </p>

                <button
                  type="button"
                  disabled={!feature.available}
                  onClick={() => onNavigate(feature.id)}
                  className={`mt-5 inline-flex w-fit items-center gap-1.5 rounded text-[13px] font-semibold transition-colors motion-reduce:transition-none ${focusRing} ${
                    feature.available
                      ? 'text-[#2563EB] hover:text-[#1D4ED8]'
                      : 'cursor-not-allowed text-[#A3ABB8]'
                  }`}
                >
                  {feature.label}
                  {feature.available && <ChevronRight size={15} strokeWidth={2} />}
                </button>
              </article>
            )
          })}
        </div>
      </section>

      <section className="home-activity grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-xl border border-[#E3E7EE] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2.5">
            <Clock3 size={17} strokeWidth={1.8} className="text-[#7A8496]" />
            <h2 className="text-[15px] font-semibold text-[#1A2233]">Recent activity</h2>
          </div>
          <div className="mt-5 flex flex-col items-center justify-center rounded-lg border border-dashed border-[#E3E7EE] bg-[#FAFBFC] px-5 py-9 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F0F3F8] text-[#7A8496]">
              <ClipboardCheck size={18} strokeWidth={1.8} />
            </span>
            <p className="mt-4 text-sm font-semibold text-[#3A4456]">Nothing here yet</p>
            <p className="mt-1 max-w-xs text-xs leading-5 text-[#8A93A3]">
              Your recent activity will appear here as you use Attendly.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#E3E7EE] bg-white p-5 sm:p-6">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EEF3FD] text-[#2563EB]">
            <GraduationCap size={20} strokeWidth={1.8} />
          </span>
          <h2 className="mt-5 text-[15px] font-semibold text-[#1A2233]">
            Built for learning.
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-[#6B7486]">
            Attendly is growing into a connected academic space for students and lecturers.
          </p>
        </div>
      </section>

      <footer className="mt-10 pb-3 text-center text-xs text-[#A3ABB8]">
        © 2026 Attendly <span className="mx-1">·</span> A JML.DEV Product
      </footer>
    </div>
  )
}
