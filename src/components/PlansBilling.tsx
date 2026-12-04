import { ArrowLeft, ArrowRight, CheckCircle2, Lock } from 'lucide-react'
import { PricingDetails } from './PremiumAccess'

type BillingInterval = 'monthly' | 'yearly'

type PlansBillingProps = {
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
  onPreviewPromo: (
    interval: BillingInterval,
    promoCode: string,
  ) => Promise<{
    promo_code: string
    original_amount_kobo: number
    discount_amount_kobo: number
    final_amount_kobo: number
  }>
  onRetry: () => void
  onBack: () => void
}

function formatDate(value: string | null) {
  if (!value) return null

  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return null

  return date.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function isFutureDate(value: string | null) {
  if (!value) return false
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) && timestamp > Date.now()
}

export default function PlansBilling({
  isGuest,
  loading,
  starting,
  purchasing,
  subscription,
  error,
  onCreateAccount,
  onStartTrial,
  onPurchase,
  onPreviewPromo,
  onRetry,
  onBack,
}: PlansBillingProps) {
  const trialActive =
    subscription?.status === 'trialing' &&
    isFutureDate(subscription.trialEndsAt)

  const paidActive =
    ['active', 'cancelled', 'past_due'].includes(subscription?.status ?? '') &&
    isFutureDate(subscription?.currentPeriodEnd ?? null)

  const accessEnd = trialActive
    ? formatDate(subscription?.trialEndsAt ?? null)
    : formatDate(subscription?.currentPeriodEnd ?? null)

  return (
    <div className="min-h-full bg-[#F6F8FB] px-5 py-10 sm:px-8 lg:px-14 lg:py-14">
      <div className="mx-auto max-w-5xl">
        <button
          type="button"
          onClick={onBack}
          className="mb-8 flex w-fit items-center gap-2 text-sm font-semibold text-[#697386] transition hover:text-[#172F59]"
        >
          <ArrowLeft size={17} />
          Back to Settings
        </button>

        <p className="text-sm font-semibold tracking-wide text-[#2563EB]">
          ATTENDLY
        </p>

        <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#172033] sm:text-4xl">
          Plans & Billing
        </h1>

        <p className="mt-3 max-w-2xl text-sm leading-7 text-[#667085] sm:text-base">
          Manage your Premium access and choose the plan that works for you.
          Attendance remains free for every student.
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
          <section className="rounded-2xl border border-[#E3E9F2] bg-white p-6">
            <h2 className="text-lg font-bold text-[#172033]">
              Your membership
            </h2>

            {loading ? (
              <div className="mt-6 flex items-center gap-3 text-sm text-[#667085]">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#DCE7FA] border-t-[#2563EB]" />
                Checking your membership...
              </div>
            ) : isGuest ? (
              <div className="mt-5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF3FD]">
                  <Lock size={19} className="text-[#2563EB]" />
                </div>
                <p className="mt-4 text-sm leading-6 text-[#667085]">
                  Create an account or log in to start a trial or purchase Premium.
                </p>
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Create account or log in
                  <ArrowRight size={16} />
                </button>
              </div>
            ) : trialActive ? (
              <div className="mt-5">
                <span className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700">
                  <CheckCircle2 size={15} />
                  Free trial active
                </span>
                <p className="mt-4 text-sm leading-6 text-[#667085]">
                  You currently have full Premium access.
                  {accessEnd ? ` Your trial ends on ${accessEnd}.` : ''}
                </p>
                <p className="mt-3 text-xs leading-5 text-[#98A2B3]">
                  Your trial will not automatically charge you.
                </p>
              </div>
            ) : paidActive ? (
              <div className="mt-5">
                <span className="inline-flex items-center gap-2 rounded-full bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-700">
                  <CheckCircle2 size={15} />
                  Premium access active
                </span>
                <p className="mt-4 text-sm leading-6 text-[#667085]">
                  Your Premium features are available.
                  {accessEnd ? ` Your current access period ends on ${accessEnd}.` : ''}
                </p>
              </div>
            ) : (
              <div className="mt-5">
                <p className="text-sm font-semibold text-[#344054]">
                  No active Premium membership
                </p>
                <p className="mt-2 text-sm leading-6 text-[#667085]">
                  {subscription
                    ? 'Your previous Premium access has ended. Choose a plan below to continue.'
                    : 'Start your five-day free trial or choose a paid plan below.'}
                </p>
                {!subscription && (
                  <button
                    type="button"
                    onClick={onStartTrial}
                    disabled={starting || purchasing !== null}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {starting ? 'Starting your trial...' : 'Start 5-day free trial'}
                    {!starting && <ArrowRight size={16} />}
                  </button>
                )}
              </div>
            )}

            {error && (
              <div className="mt-5 border-t border-[#E3E9F2] pt-4">
                <p role="alert" className="text-sm leading-6 text-red-600">
                  {error}
                </p>
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2 text-sm font-semibold text-[#2563EB] hover:underline"
                >
                  Check again
                </button>
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-[#172033] p-6 text-white sm:p-8">
            <h2 className="text-xl font-bold">Choose your Premium plan</h2>
            <p className="mt-2 text-sm leading-6 text-white/60">
              Unlock StudyMate, lecture notes, AI lecture review and study materials.
            </p>

            <PricingDetails
              onPurchase={isGuest ? undefined : onPurchase}
              onPreviewPromo={isGuest ? undefined : onPreviewPromo}
              purchasing={purchasing}
            />

            {isGuest && (
              <p className="mt-4 text-xs leading-5 text-white/55">
                Sign in or create an account to continue to checkout.
              </p>
            )}

            <p className="mt-4 text-xs leading-6 text-white/50">
              Payments are made securely through Paystack. Plans are manually
              renewed; no automatic recurring charges.
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}
