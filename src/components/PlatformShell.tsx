import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Home,
  ClipboardCheck,
  GraduationCap,
  BookOpen,
  WalletCards,
  Settings,
  TicketPercent,
  ChevronsLeft,
  ChevronsRight,
  UserRound,
} from 'lucide-react'
import { LogoMark, Wordmark } from './Logo'

export type Section =
  | 'home'
  | 'attendance'
  | 'studymate'
  | 'lecture-notes'
  | 'plans'
  | 'settings'
  | 'promos'

type PlatformShellProps = {
  active: Section
  onNavigate: (section: Section) => void
  children: ReactNode
  immersive?: boolean
  showPromos?: boolean
  profileName: string
  isGuest: boolean
}

const navigation = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'attendance', label: 'Attendance', icon: ClipboardCheck },
  { id: 'studymate', label: 'StudyMate', icon: GraduationCap },
  { id: 'lecture-notes', label: 'Lecture Notes', icon: BookOpen },
  { id: 'plans', label: 'Plans & Billing', icon: WalletCards },
  { id: 'promos', label: 'Promo Management', icon: TicketPercent },
  { id: 'settings', label: 'Settings', icon: Settings },
] as const

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-1'

export function PlatformShell({
  active,
  onNavigate,
  children,
  immersive = false,
  showPromos = false,
  profileName,
  isGuest,
}: PlatformShellProps) {
    const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0
    }
  }, [active])


  const [expanded, setExpanded] = useState(() => {
    try {
      return localStorage.getItem('attendly-nav-expanded') !== 'false'
    } catch {
      return true
    }
  })

  function toggleExpanded() {
    setExpanded((current) => {
      const next = !current
      try {
        localStorage.setItem('attendly-nav-expanded', String(next))
      } catch {
        // Navigation remains functional without storage.
      }
      return next
    })
  }

  const visibleNavigation = navigation.filter(
    (item) => item.id !== 'promos' || showPromos,
  )
  const primaryNavigation = visibleNavigation.filter(
    (item) => item.id !== 'settings',
  )
  const mobileNavigation = visibleNavigation.filter(
    (item) => item.id !== 'promos' && item.id !== 'plans',
  )

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-[#F7F8FA] text-[#1A2233] antialiased">
      {/* Desktop sidebar */}
      <aside
        className={`hidden h-full shrink-0 flex-col border-r border-[#E6E9EF] bg-white transition-[width] duration-200 motion-reduce:transition-none md:flex ${
          expanded ? 'w-[248px]' : 'w-[72px]'
        }`}
      >
        <div
          className={`flex h-[76px] shrink-0 items-center ${
            expanded ? 'gap-3 px-5' : 'justify-center'
          }`}
        >
          <LogoMark size={34} />
          {expanded && (
            <div className="min-w-0">
              <Wordmark className="block text-[20px] leading-none" />
              <span className="mt-1.5 block whitespace-nowrap text-[10px] font-medium tracking-wide text-[#8A93A3]">
                Create. Share. Collect. Done.
              </span>
            </div>
          )}
        </div>

        <nav
          className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-6 pt-4"
          aria-label="Main navigation"
        >
          {primaryNavigation.map(({ id, label, icon: Icon }) => {
            const selected = active === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(id)}
                title={!expanded ? label : undefined}
                aria-label={!expanded ? label : undefined}
                aria-current={selected ? 'page' : undefined}
                className={`group relative flex h-10 shrink-0 items-center rounded-lg text-[13.5px] font-medium transition-colors motion-reduce:transition-none ${focusRing} ${
                  expanded ? 'gap-3 px-3' : 'justify-center'
                } ${
                  selected
                    ? 'bg-[#EEF3FD] text-[#1D4ED8]'
                    : 'text-[#5B6577] hover:bg-[#F3F5F8] hover:text-[#1A2233]'
                }`}
              >
                {selected && (
                  <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2563EB]" />
                )}
                <Icon
                  size={18}
                  strokeWidth={selected ? 2 : 1.7}
                  className={
                    selected
                      ? 'text-[#2563EB]'
                      : 'text-[#7A8496] group-hover:text-[#1A2233]'
                  }
                />
                {expanded && <span>{label}</span>}
              </button>
            )
          })}
        </nav>

        <div className="shrink-0 border-t border-[#EEF0F4] p-3">
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            title={!expanded ? 'Settings' : undefined}
            aria-label={!expanded ? 'Settings' : undefined}
            aria-current={active === 'settings' ? 'page' : undefined}
            className={`group relative flex h-10 w-full items-center rounded-lg text-[13.5px] font-medium transition-colors motion-reduce:transition-none ${focusRing} ${
              expanded ? 'gap-3 px-3' : 'justify-center'
            } ${
              active === 'settings'
                ? 'bg-[#EEF3FD] text-[#1D4ED8]'
                : 'text-[#5B6577] hover:bg-[#F3F5F8] hover:text-[#1A2233]'
            }`}
          >
            {active === 'settings' && (
              <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#2563EB]" />
            )}
            <Settings
              size={18}
              strokeWidth={active === 'settings' ? 2 : 1.7}
              className={
                active === 'settings'
                  ? 'text-[#2563EB]'
                  : 'text-[#7A8496] group-hover:text-[#1A2233]'
              }
            />
            {expanded && <span>Settings</span>}
          </button>

          <button
            type="button"
            onClick={toggleExpanded}
            className={`mt-1 flex h-9 w-full items-center rounded-lg text-xs font-medium text-[#8A93A3] transition-colors hover:bg-[#F3F5F8] hover:text-[#1A2233] motion-reduce:transition-none ${focusRing} ${
              expanded ? 'gap-3 px-3' : 'justify-center'
            }`}
            aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {expanded ? (
              <>
                <ChevronsLeft size={18} strokeWidth={1.7} />
                <span>Collapse</span>
              </>
            ) : (
              <ChevronsRight size={18} strokeWidth={1.7} />
            )}
          </button>

          {expanded && (
            <p className="px-3 pb-1 pt-3 text-[10.5px] text-[#A3ABB8]">
              Ã‚Â© 2026 Attendly Ã‚Â· A JML.DEV Product
            </p>
          )}
        </div>
      </aside>

      {/* Main workspace */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Mobile brand header */}
        {!immersive && (
          <header className="relative z-30 flex h-[60px] shrink-0 items-center justify-between border-b border-[#E6E9EF] bg-white px-4 md:hidden">
            <div className="flex items-center gap-2.5">
              <LogoMark size={30} />
              <Wordmark className="text-lg" />
            </div>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              aria-label="Open account settings"
              className={`flex h-10 items-center gap-2 rounded-full border border-[#E6E9EF] bg-white py-1 pl-1 pr-3 text-[#344054] transition hover:bg-[#F7F8FA] ${focusRing}`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EEF3FD] text-[#2563EB]">
                <UserRound size={17} />
              </span>
              <span className="max-w-[100px] truncate text-xs font-semibold">
                {profileName || (isGuest ? 'Guest' : 'Profile')}
              </span>
            </button>
          </header>
        )}

        <main
  ref={mainRef}
  className={`min-h-0 min-w-0 flex-1 overscroll-contain ${
    immersive
      ? 'overflow-hidden pb-0'
      : 'overflow-y-auto pb-24 md:pb-0'
  }`}
>
          {children}
        </main>

        {/* Permanent mobile navigation */}
        {!immersive && (
          <nav
            className="grid h-[68px] shrink-0 grid-cols-5 border-t border-[#E6E9EF] bg-white px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
            aria-label="Mobile navigation"
          >
            {mobileNavigation.map(({ id, label, icon: Icon }) => {
              const selected = active === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onNavigate(id)}
                  aria-current={selected ? 'page' : undefined}
                  className={`relative flex min-w-0 flex-col items-center justify-center gap-1 transition-colors motion-reduce:transition-none ${focusRing} ${
                    selected ? 'text-[#1D4ED8]' : 'text-[#8A93A3]'
                  }`}
                >
                  {selected && (
                    <span className="absolute left-1/2 top-0 h-[2px] w-7 -translate-x-1/2 rounded-b-full bg-[#2563EB]" />
                  )}
                  <Icon size={20} strokeWidth={selected ? 2.1 : 1.7} />
                  <span className="max-w-full truncate text-[10.5px] font-medium">
                    {label}
                  </span>
                </button>
              )
            })}
          </nav>
        )}
      </div>
    </div>
  )
}


