
import { useState } from 'react'
import { ArrowRight, Check, Lock } from 'lucide-react'

type BillingInterval = 'monthly' | 'yearly'

type PremiumAccessProps = {
  isGuest: boolean
  loading: boolean
  starting: boolean
  purchasing: BillingInterval | null
  subscription: {
    status: string
    trialEndsAt: string | null
    currentPeriodEnd: string | null
  } | null
  error: string
  onCreateAccount: () => void
  onStartTrial: () => void
  onPurchase: (interval: BillingInterval, promoCode: string) => void
  onRetry: () => void
}

const features = [
  {
    title: 'StudyMate',
    detail: 'Ask questions and get answers grounded in your own material.',
  },
  {
    title: 'Lecture recording and notes',
    detail: 'Capture a lecture and keep clean notes alongside it.',
  },
  {
    title: 'AI lecture review',
    detail: 'Go back over what was covered and what you missed.',
  },
  {
    title: 'Study materials and exports',
    detail: 'Turn your notes into material you can revise from and share.',
  },
]

const primaryButton =
  'inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#1D4ED8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60'

const secondaryButton =
  'inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/[0.06] px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/[0.12] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60'

function isFutureDate(value: string | null) {
  if (!value) return false

  const timestamp = new Date(value).getTime()

  return Number.isFinite(timestamp) && timestamp > Date.now()
}

export function PricingDetails({
  onPurchase,
  onPreviewPromo,
  purchasing,
}: {
  onPurchase?: (interval: BillingInterval, promoCode: string) => void
  onPreviewPromo?: (
    interval: BillingInterval,
    promoCode: string,
  ) => Promise<{
    promo_code: string
    original_amount_kobo: number
    discount_amount_kobo: number
    final_amount_kobo: number
  }>
  purchasing?: BillingInterval | null
}) {
  const [promoCode, setPromoCode] = useState('')
  const [preview, setPreview] = useState<{
    interval: BillingInterval
    promo_code: string
    original_amount_kobo: number
    discount_amount_kobo: number
    final_amount_kobo: number
  } | null>(null)
  const [checkingInterval, setCheckingInterval] = useState<BillingInterval | null>(null)
  const [previewError, setPreviewError] = useState('')

  async function checkPromo(interval: BillingInterval) {
    if (!onPreviewPromo || !promoCode.trim()) {
      setPreviewError('Enter a promo code first.')
      return
    }

    const code = promoCode.trim()
    setCheckingInterval(interval)
    setPreview(null)
    setPreviewError('')

    try {
      const result = await onPreviewPromo(interval, code)
      setPreview({ ...result, interval })
    } catch (error) {
      setPreviewError(
        error instanceof Error ? error.message : 'Could not check this promo code.',
      )
    } finally {
      setCheckingInterval(null)
    }
  }

  const formatNaira = (amountKobo: number) =>
    new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      maximumFractionDigits: 0,
    }).format(amountKobo / 100)

  return (
    <div className="mt-8 rounded-xl border border-white/10 bg-white/[0.05] p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#93C5FD]">
        Premium pricing
      </p>

      <div className="mt-5 space-y-4">
        <div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-white">Monthly plan</p>
              <p className="mt-1 text-xs text-white/50">Billed every month</p>
            </div>

            <p className="text-xl font-bold text-white">
              {'\u20A6'}1,500
              <span className="text-xs font-normal text-white/50"> / month</span>
            </p>
          </div>

          {onPurchase && (
            <button
              type="button"
              onClick={() => onPurchase('monthly', promoCode.trim())}
              disabled={purchasing !== null}
              className={`${secondaryButton} mt-3`}
            >
              {purchasing === 'monthly' ? 'Opening checkout...' : 'Pay monthly'}
              {purchasing !== 'monthly' && <ArrowRight size={16} />}
            </button>
          )}
        </div>

        <div className="h-px bg-white/10" />

        <div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-white">Annual plan</p>
              <p className="mt-1 text-xs text-[#93C5FD]">
                Save {'\u20A6'}3,000 yearly
              </p>
            </div>

            <p className="text-xl font-bold text-white">
              {'\u20A6'}15,000
              <span className="text-xs font-normal text-white/50"> / year</span>
            </p>
          </div>

          {onPurchase && (
            <button
              type="button"
              onClick={() => onPurchase('yearly', promoCode.trim())}
              disabled={purchasing !== null}
              className={`${primaryButton} mt-3`}
            >
              {purchasing === 'yearly' ? 'Opening checkout...' : 'Pay annually'}
              {purchasing !== 'yearly' && <ArrowRight size={16} />}
            </button>
          )}
        </div>
      </div>

      {onPurchase && (
        <div className="mt-5 border-t border-white/10 pt-5">
          <label
            htmlFor="attendly-promo-code"
            className="mb-2 block text-sm font-medium text-white"
          >
            Have a promo code?
          </label>
          <input
            id="attendly-promo-code"
            type="text"
            value={promoCode}
            onChange={(event) => {
              setPromoCode(event.target.value.toUpperCase())
              setPreview(null)
              setPreviewError('')
            }}
            placeholder="Enter promo code"
            maxLength={32}
            autoComplete="off"
            disabled={purchasing !== null}
            className="w-full rounded-xl border border-white/15 bg-white/[0.08] px-4 py-3 text-sm uppercase tracking-wide text-white placeholder:normal-case placeholder:text-white/35 focus:border-[#93C5FD] focus:outline-none disabled:opacity-50"
          />
          {onPreviewPromo && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => checkPromo('monthly')}
                disabled={!promoCode.trim() || checkingInterval !== null || purchasing != null}
                className="rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
              >
                {checkingInterval === 'monthly' ? 'Checking...' : 'Check monthly'}
              </button>
              <button
                type="button"
                onClick={() => checkPromo('yearly')}
                disabled={!promoCode.trim() || checkingInterval !== null || purchasing != null}
                className="rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
              >
                {checkingInterval === 'yearly' ? 'Checking...' : 'Check annually'}
              </button>
            </div>
          )}

          {previewError && (
            <p role="alert" className="mt-3 text-xs leading-5 text-red-300">
              {previewError}
            </p>
          )}

          {preview && (
            <div className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-4">
              <p className="text-xs font-semibold text-emerald-300">
                {preview.promo_code} applied to the {preview.interval} plan
              </p>
              <div className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3 text-white/65">
                  <span>Original price</span>
                  <span>{formatNaira(preview.original_amount_kobo)}</span>
                </div>
                <div className="flex justify-between gap-3 text-emerald-300">
                  <span>Discount</span>
                  <span>-{formatNaira(preview.discount_amount_kobo)}</span>
                </div>
                <div className="flex justify-between gap-3 border-t border-white/15 pt-2 font-bold text-white">
                  <span>You pay</span>
                  <span>{formatNaira(preview.final_amount_kobo)}</span>
                </div>
              </div>
            </div>
          )}

          {!onPreviewPromo && (
            <p className="mt-2 text-xs leading-5 text-white/50">
              Your code will be checked securely when you continue to checkout.
            </p>
          )}
        </div>
      )}
      <p className="mt-4 border-t border-white/10 pt-4 text-xs leading-6 text-white/60">
        The annual plan works out to {'\u20A6'}1,250 per month when billed yearly.
      </p>
    </div>
  )
}

export default function PremiumAccess({
  isGuest,
  loading,
  starting,
  purchasing,
  subscription,
  error,
  onCreateAccount,
  onStartTrial,
  onPurchase,
  onRetry,
}: PremiumAccessProps) {
  const status = subscription?.status

  const trialExpired =
    status === 'expired' ||
    (status === 'trialing' &&
      !isFutureDate(subscription?.trialEndsAt ?? null))

  const paidPeriodEnded =
    ['active', 'cancelled', 'past_due'].includes(status ?? '') &&
    !isFutureDate(subscription?.currentPeriodEnd ?? null)

  const accessEnded = trialExpired || paidPeriodEnded

  return (
    <div className="min-h-full bg-[#F6F8FB] px-5 py-12 sm:px-8 lg:px-14 lg:py-20">
      <div className="mx-auto grid max-w-5xl gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-20">
        <section className="flex flex-col">
          <p className="text-sm font-semibold tracking-wide text-[#2563EB]">
            ATTENDLY PREMIUM
          </p>

          <h1 className="mt-5 text-4xl font-bold leading-[1.1] tracking-tight text-[#172033] sm:text-5xl">
            Understand more of every lecture.
          </h1>

          <p className="mt-5 max-w-md text-base leading-7 text-[#596579]">
            Tools for following lectures, keeping your notes in order and
            studying with less guesswork.
          </p>

          <ul className="mt-10 divide-y divide-[#E3E9F2] border-y border-[#E3E9F2]">
            {features.map((feature) => (
              <li key={feature.title} className="flex gap-4 py-5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E8F0FF]">
                  <Check
                    size={17}
                    strokeWidth={2.5}
                    className="text-[#2563EB]"
                    aria-hidden="true"
                  />
                </div>

                <div>
                  <p className="text-sm font-semibold text-[#172033]">
                    {feature.title}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-[#667085]">
                    {feature.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-6 inline-flex w-fit items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-[#475467] ring-1 ring-[#E3E9F2]">
            <Check size={15} className="text-[#2563EB]" />
            Attendance remains free for everyone.
          </div>
        </section>

        <section className="lg:pt-10">
          <div className="rounded-2xl bg-[#172033] p-7 text-white shadow-[0_24px_60px_-28px_rgba(23,32,51,0.45)] sm:p-9">
            {loading ? (
              <div className="py-14" role="status" aria-live="polite">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/20 border-t-[#60A5FA] motion-reduce:animate-none" />
                <p className="mt-5 text-sm text-white/65">
                  Checking your Premium access...
                </p>
              </div>
            ) : isGuest ? (
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
                  <Lock size={19} className="text-[#93C5FD]" aria-hidden="true" />
                </div>

                <h2 className="mt-6 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
                  Create an account to continue
                </h2>

                <p className="mt-4 text-sm leading-7 text-white/65">
                  StudyMate and Lecture Notes require an Attendly account.
                  Log in or sign up to start your 5-day free Premium trial.
                </p>

                <button
                  type="button"
                  onClick={onCreateAccount}
                  className={`${primaryButton} mt-8`}
                >
                  Create account or log in
                  <ArrowRight size={16} />
                </button>

                <PricingDetails />
              </div>
            ) : accessEnded ? (
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#93C5FD]">
                  Premium membership
                </p>

                <h2 className="mt-4 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
                  Your Premium access has ended
                </h2>

                <p className="mt-4 text-sm leading-7 text-white/65">
                  Choose a plan to continue using StudyMate and Lecture Notes.
                  Your saved documents and learning history are safe.
                </p>

                <PricingDetails
                  onPurchase={onPurchase}
                  purchasing={purchasing}
                />
              </div>
            ) : (
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#93C5FD]">
                  Your learning journey starts here
                </p>

                <h2 className="mt-4 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
                  Start your 5-day free trial
                </h2>

                <p className="mt-4 text-sm leading-7 text-white/65">
                  Experience every Premium feature for five days. No payment
                  details are needed to begin.
                </p>

                <button
                  type="button"
                  onClick={onStartTrial}
                  disabled={starting || purchasing !== null}
                  className={`${primaryButton} mt-8`}
                >
                  {starting ? 'Starting your trial...' : 'Start free trial'}
                  {!starting && <ArrowRight size={16} />}
                </button>

                <PricingDetails
                  onPurchase={onPurchase}
                  purchasing={purchasing}
                />

                <p className="mt-4 text-xs leading-6 text-white/50">
                  Your trial lasts five days. It will not automatically charge
                  you when it ends. You'll need to choose a plan and pay to
                  continue using Premium.
                </p>
              </div>
            )}

            {error && (
              <div className="mt-7 border-t border-white/10 pt-5">
                <p role="alert" className="text-sm leading-6 text-red-300">
                  {error}
                </p>

                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2 text-sm font-semibold text-[#93C5FD] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Try again
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}


