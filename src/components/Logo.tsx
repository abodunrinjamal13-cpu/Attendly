
type MarkProps = {
  size?: number
  /** 'color' = brand blues, 'white' = for blue backgrounds */
  tone?: 'color' | 'white'
  className?: string
}

type AnimatedMarkProps = MarkProps & {
  mode?: 'ambient' | 'intro'
}

export function LogoMark({ size = 40, tone = 'color', className }: MarkProps) {
  const main = tone === 'white' ? '#FFFFFF' : '#2563EB'
  const check = tone === 'white' ? '#FFFFFF' : '#1D4ED8'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label="Attendly"
      className={className}
    >
      <path
        d="M52 92 L30 92 Q14 92 14 76 L14 36 Q14 20 30 20 L78 20 Q94 20 94 36 L94 50"
        fill="none"
        stroke={main}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="31" y="9" width="9" height="20" rx="4.5" fill={main} />
      <rect x="68" y="9" width="9" height="20" rx="4.5" fill={main} />
      <circle cx="54" cy="46" r="9" fill={main} />
      <path d="M36 76 Q36 62 54 62 Q72 62 72 76 Z" fill={main} />
      <path
        d="M60 88 L72 100 L108 54"
        fill="none"
        stroke={check}
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Animated version of the original Attendly mark. */
export function AnimatedLogoMark({
  size = 120,
  tone = 'color',
  className = '',
  mode = 'ambient',
}: AnimatedMarkProps) {
  const main = tone === 'white' ? '#FFFFFF' : '#2563EB'
  const check = tone === 'white' ? '#FFFFFF' : '#1D4ED8'

  return (
    <span
      className={`attendly-animated-mark attendly-animated-mark-${mode} ${className}`}
      style={{ width: size, height: size }}
      aria-label="Attendly"
      role="img"
    >
      <style>{`
        @keyframes attendly-frame-draw {
          from { stroke-dashoffset: 1; }
          to { stroke-dashoffset: 0; }
        }

        @keyframes attendly-check-draw {
          from { stroke-dashoffset: 1; opacity: 0.3; }
          to { stroke-dashoffset: 0; opacity: 1; }
        }

        @keyframes attendly-person-appear {
          from { opacity: 0; transform: translateY(5px) scale(0.88); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes attendly-mark-float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-5px); }
        }

        @keyframes attendly-mark-glow {
          0%, 100% { opacity: 0.12; transform: scale(0.92); }
          50% { opacity: 0.26; transform: scale(1.08); }
        }

        .attendly-animated-mark {
          display: inline-flex;
          flex: none;
          align-items: center;
          justify-content: center;
          position: relative;
          isolation: isolate;
        }

        .attendly-animated-mark svg {
          position: relative;
          z-index: 1;
          width: 100%;
          height: 100%;
          overflow: visible;
        }

        .attendly-animated-mark .mark-frame {
          stroke-dasharray: 1;
          stroke-dashoffset: 0;
        }

        .attendly-animated-mark .mark-check {
          stroke-dasharray: 1;
          stroke-dashoffset: 0;
        }

        .attendly-animated-mark .mark-person {
          transform-box: fill-box;
          transform-origin: center;
        }

        .attendly-animated-mark-intro .mark-frame {
          animation: attendly-frame-draw 1s cubic-bezier(.65,0,.35,1) both;
        }

        .attendly-animated-mark-intro .mark-person {
          opacity: 0;
          animation: attendly-person-appear .55s ease-out .55s both;
        }

        .attendly-animated-mark-intro .mark-check {
          stroke-dashoffset: 1;
          animation: attendly-check-draw .65s cubic-bezier(.65,0,.35,1) .95s both;
        }

        .attendly-animated-mark-ambient {
          animation: attendly-mark-float 5s ease-in-out 1.6s infinite;
        }

        .attendly-animated-mark-ambient .mark-frame,
        .attendly-animated-mark-ambient .mark-check {
          animation: attendly-frame-draw 1s cubic-bezier(.65,0,.35,1) both;
        }

        .attendly-animated-mark-ambient .mark-person {
          opacity: 0;
          animation: attendly-person-appear .55s ease-out .45s both;
        }

        .attendly-animated-mark-ambient .mark-check {
          animation-delay: .85s;
        }

        @media (prefers-reduced-motion: reduce) {
          .attendly-animated-mark,
          .attendly-animated-mark *,
          .attendly-animated-mark::before {
            animation: none !important;
            transition: none !important;
          }

          .attendly-animated-mark .mark-frame,
          .attendly-animated-mark .mark-check {
            stroke-dashoffset: 0 !important;
          }

          .attendly-animated-mark .mark-person {
            opacity: 1 !important;
          }
        }
      `}</style>

      <svg viewBox="0 0 120 120" fill="none" aria-hidden="true">
        <path
          className="mark-frame"
          pathLength="1"
          d="M52 92 L30 92 Q14 92 14 76 L14 36 Q14 20 30 20 L78 20 Q94 20 94 36 L94 50"
          stroke={main}
          strokeWidth="7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="31" y="9" width="9" height="20" rx="4.5" fill={main} />
        <rect x="68" y="9" width="9" height="20" rx="4.5" fill={main} />

        <g className="mark-person">
          <circle cx="54" cy="46" r="9" fill={main} />
          <path d="M36 76 Q36 62 54 62 Q72 62 72 76 Z" fill={main} />
        </g>

        <path
          className="mark-check"
          pathLength="1"
          d="M60 88 L72 100 L108 54"
          stroke={check}
          strokeWidth="10"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

type WordmarkProps = {
  tone?: 'color' | 'white'
  className?: string
}

/** "Attend" + highlighted "ly". Size it with a text-* class. */
export function Wordmark({ tone = 'color', className = '' }: WordmarkProps) {
  const base = tone === 'white' ? 'text-white' : 'text-[#0B1F3A]'
  const accent = tone === 'white' ? 'text-blue-200' : 'text-blue-600'

  return (
    <span
      className={`font-extrabold leading-none tracking-[-0.035em] ${base} ${className}`}
    >
      Attend<span className={accent}>ly</span>
    </span>
  )
}

/** Horizontal lockup used in the app header. */
export function LogoLockup({ markSize = 36 }: { markSize?: number }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark size={markSize} />
      <div className="h-8 w-px bg-slate-300" aria-hidden="true" />
      <div>
        <Wordmark className="block text-2xl" />
        <span className="mt-1 block text-[9px] font-medium uppercase tracking-[0.22em] text-slate-500">
          Create. Share. Collect. Done.
        </span>
      </div>
    </div>
  )
}
