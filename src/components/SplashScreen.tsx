
import { useEffect, useState } from 'react'
import { AnimatedLogoMark, Wordmark } from './Logo'

/** Branded animated splash screen. */
export function SplashScreen() {
  const [visible, setVisible] = useState(true)
  const [fading, setFading] = useState(false)

  useEffect(() => {
    const fade = window.setTimeout(() => setFading(true), 2600)
    const done = window.setTimeout(() => setVisible(false), 3150)

    return () => {
      window.clearTimeout(fade)
      window.clearTimeout(done)
    }
  }, [])

  if (!visible) return null

  return (
    <div
      aria-hidden="true"
      className={`attendly-splash fixed inset-0 z-50 flex flex-col items-center justify-between overflow-hidden px-8 pb-10 pt-10 transition-opacity duration-700 motion-reduce:transition-none ${
        fading ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <style>{`
        @keyframes splash-light {
          0%, 100% { opacity: .2; transform: scale(.85); }
          50% { opacity: .42; transform: scale(1.15); }
        }

        @keyframes splash-orbit {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        @keyframes splash-orbit-reverse {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }

        @keyframes splash-wordmark {
          from { opacity: 0; transform: translateY(15px); letter-spacing: .04em; }
          to { opacity: 1; transform: translateY(0); letter-spacing: -.035em; }
        }

        @keyframes splash-tagline {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes splash-particle {
          0%, 100% { opacity: .3; transform: translateY(0); }
          50% { opacity: .9; transform: translateY(-9px); }
        }

        .attendly-splash {
          background:
            radial-gradient(ellipse at 50% 42%, rgba(147,197,253,.22), transparent 36%),
            linear-gradient(145deg, #2563EB 0%, #1D4ED8 52%, #153B96 100%);
        }

        .splash-light {
          animation: splash-light 5s ease-in-out infinite;
        }

        .splash-orbit {
          animation: splash-orbit 26s linear infinite;
        }

        .splash-orbit-reverse {
          animation: splash-orbit-reverse 21s linear infinite;
        }

        .splash-wordmark {
          animation: splash-wordmark .8s cubic-bezier(.2,.7,.2,1) 1.5s both;
        }

        .splash-tagline {
          animation: splash-tagline .7s ease-out 1.85s both;
        }

        .splash-particle {
          animation: splash-particle 3s ease-in-out infinite;
        }

        @media (prefers-reduced-motion: reduce) {
          .attendly-splash *,
          .attendly-splash *::before {
            animation: none !important;
            transition-duration: .01ms !important;
          }

          .attendly-splash .splash-wordmark,
          .attendly-splash .splash-tagline {
            opacity: 1;
            transform: none;
          }
        }
      `}</style>

      {/* Ambient background details */}
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-blue-300/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-32 h-[480px] w-[480px] rounded-full bg-blue-950/25 blur-3xl" />

      {/* Brand reveal */}
      <div className="relative flex flex-1 flex-col items-center justify-center">
        <div className="splash-light pointer-events-none absolute h-72 w-72 rounded-full bg-blue-200/30 blur-[70px]" />

        <div className="relative flex h-64 w-64 items-center justify-center">
          <div className="splash-orbit absolute h-60 w-60 rounded-full border border-white/10">
            <span className="splash-particle absolute -top-1 left-1/2 h-2 w-2 rounded-full bg-white shadow-[0_0_15px_rgba(255,255,255,.9)]" />
          </div>

          <div className="splash-orbit-reverse absolute h-48 w-48 rounded-full border border-white/10">
            <span className="splash-particle absolute bottom-5 right-1 h-2.5 w-2.5 rounded-full bg-blue-200 shadow-[0_0_14px_rgba(191,219,254,.9)]" />
          </div>

          <AnimatedLogoMark
            size={150}
            tone="white"
            mode="intro"
            className="relative z-10 drop-shadow-[0_12px_30px_rgba(10,35,100,.25)]"
          />
        </div>

        <div className="mt-1 flex flex-col items-center gap-3">
          <Wordmark
            tone="white"
            className="splash-wordmark block text-[48px] sm:text-[56px]"
          />

          <span className="splash-tagline text-center text-[11px] font-semibold uppercase tracking-[0.25em] text-blue-100/90 sm:text-[12px]">
            Create. Share. Collect. Done.
          </span>
        </div>
      </div>

      {/* Footer */}
      <div className="relative flex flex-col items-center gap-3">
        <div className="h-px w-12 bg-gradient-to-r from-transparent via-white/50 to-transparent" />
        <span className="text-[12px] font-medium tracking-wide text-blue-100/80">
          A JML.DEV Product
        </span>
      </div>
    </div>
  )
}
