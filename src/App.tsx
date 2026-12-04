
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Sparkles,
  UserRound,
  Mail,
  Lock,
  LogOut,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import Attendance from './Attendance'
import Home from './Home'
import StudyMate from './StudyMate'
import LectureNotes from './components/LectureNotes'
import PremiumAccess from './components/PremiumAccess'
import PlansBilling from './components/PlansBilling'
import TrialReminder from './components/TrialReminder'
import PromoManagement from './components/PromoManagement'
import {
  PlatformShell,
  type Section,
} from './components/PlatformShell'
import { SplashScreen } from './components/SplashScreen'
import { supabase } from './lib/supabase'

type AuthStatus = 'loading' | 'ready' | 'error'
type AccountMode = 'register' | 'login'
type BillingInterval = 'monthly' | 'yearly'

type Subscription = {
  id: string
  planCode: string
  status: string
  billingInterval: string | null
  trialStartedAt: string | null
  trialEndsAt: string | null
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
}

let guestSessionPromise: Promise<void> | null = null

function ensureGuestSession(): Promise<void> {
  if (!guestSessionPromise) {
    guestSessionPromise = (async () => {
      const { data, error } = await supabase.auth.getSession()

      if (error) throw error
      if (data.session) return

      const { error: signInError } =
        await supabase.auth.signInAnonymously()

      if (signInError) throw signInError
    })().catch((error) => {
      guestSessionPromise = null
      throw error
    })
  }

  return guestSessionPromise
}

function isFutureDate(value: string | null): boolean {
  if (!value) return false

  const timestamp = new Date(value).getTime()

  return Number.isFinite(timestamp) && timestamp > Date.now()
}

function App() {
  const [active, setActive] = useState<Section>(() =>
    getSection(window.location.pathname),
  )
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading')
  const [user, setUser] = useState<User | null>(null)
  const [adminAccess, setAdminAccess] = useState<boolean | null>(null)
  const [studyMateChatOpen, setStudyMateChatOpen] = useState(false)

  const [subscription, setSubscription] =
    useState<Subscription | null>(null)
  const [subscriptionLoading, setSubscriptionLoading] = useState(false)
  const [subscriptionError, setSubscriptionError] = useState('')
  const [startingTrial, setStartingTrial] = useState(false)
  const [subscriptionRefresh, setSubscriptionRefresh] = useState(0)
  const [purchasingInterval, setPurchasingInterval] =
    useState<BillingInterval | null>(null)
  const paymentCallbackHandled = useRef(false)

  const isGuest = !user || Boolean(user.is_anonymous)

  const hasPremiumAccess =
    (
      subscription?.status === 'trialing' &&
      isFutureDate(subscription.trialEndsAt)
    ) ||
    (
      ['active', 'cancelled', 'past_due'].includes(
        subscription?.status ?? '',
      ) &&
      isFutureDate(subscription?.currentPeriodEnd ?? null)
    )

  // Keep the current user synchronized with Supabase authentication.
  useEffect(() => {
    let mounted = true

    const {
      data: { subscription: authListener },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setUser(session?.user ?? null)
      }
    })

    async function initializeAuth() {
      try {
        await ensureGuestSession()

        const { data, error } = await supabase.auth.getUser()

        if (error) throw error

        if (mounted) {
          setUser(data.user)
          setAuthStatus('ready')
        }
      } catch (error) {
        console.error('Attendly authentication failed:', error)

        if (mounted) {
          setAuthStatus('error')
        }
      }
    }

    initializeAuth()

    return () => {
      mounted = false
      authListener.unsubscribe()
    }
  }, [])

  // The server decides whether this session can manage promo codes.
  useEffect(() => {
    let mounted = true

    async function checkAdminAccess() {
      if (!user || user.is_anonymous) {
        if (mounted) setAdminAccess(false)
        return
      }

      try {
        const { data, error } = await supabase.functions.invoke(
          'manage-promos',
          { body: { action: 'list' } },
        )

        // Only update access after a successful server response.
        // Temporary network/function errors must not revoke an existing admin session.
        if (mounted && !error) {
          setAdminAccess(data?.success === true)
        }
      } catch {
        // Keep the previous access state during temporary failures.
      }
    }

    void checkAdminAccess()

    return () => {
      mounted = false
    }
  }, [user?.id, user?.is_anonymous])

  useEffect(() => {
    if (active === 'promos' && adminAccess === false) {
      navigate('home')
    }
  }, [active, adminAccess])
  // Load Premium status for the profile menu. This action does not start a trial.
  useEffect(() => {
    if (!user || user.is_anonymous) {
      setSubscriptionLoading(false)
      setSubscription(null)
      setSubscriptionError('')
      return
    }

    let mounted = true

    async function loadSubscription() {
      setSubscriptionLoading(true)
      setSubscriptionError('')

      try {
        const { data, error } = await supabase.functions.invoke(
          'manage-subscription',
          {
            body: { action: 'get_status' },
          },
        )

        if (error) throw error

        if (!data?.success) {
          throw new Error(
            data?.error || 'Could not check your Premium access.',
          )
        }

        if (mounted) {
          setSubscription(data.subscription ?? null)
        }
      } catch (error) {
        console.error('Subscription check failed:', error)

        if (mounted) {
          setSubscriptionError(
            error instanceof Error
              ? error.message
              : 'Could not check your Premium access.',
          )
        }
      } finally {
        if (mounted) {
          setSubscriptionLoading(false)
        }
      }
    }

    loadSubscription()

    return () => {
      mounted = false
    }
  }, [
    user?.id,
    user?.is_anonymous,
    subscriptionRefresh,
  ])

  // Verify the transaction after Paystack redirects back to Attendly.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)

    if (params.get('payment') !== 'callback') return
    if (authStatus !== 'ready') return
    if (paymentCallbackHandled.current) return

    paymentCallbackHandled.current = true

    const reference = params.get('reference') || params.get('trxref')

    async function verifyReturnedPayment() {
      try {
        if (!reference) {
          throw new Error('Payment reference is missing. Please try again.')
        }

        if (!user || user.is_anonymous) {
          throw new Error('Please sign in to verify your payment.')
        }

        const { data, error } = await supabase.functions.invoke(
          'verify-payment',
          {
            body: { reference },
          },
        )

        if (error) throw error

        if (!data?.success) {
          throw new Error(
            data?.error || 'Payment verification failed. Please try again.',
          )
        }

        setSubscriptionError('')
      } catch (error) {
        console.error('Payment verification failed:', error)

        setSubscriptionError(
          error instanceof Error
            ? error.message
            : 'Could not verify your payment. Please try again.',
        )
      } finally {
        setPurchasingInterval(null)

        window.history.replaceState({}, '', '/plans')
        setActive('plans')
        setSubscriptionRefresh((value) => value + 1)
      }
    }

    verifyReturnedPayment()
  }, [authStatus, user?.id, user?.is_anonymous])

  useEffect(() => {
    const handlePopState = () => {
      setActive(getSection(window.location.pathname))
    }

    window.addEventListener('popstate', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  function retryAuthentication() {
    setAuthStatus('loading')

    ensureGuestSession()
      .then(async () => {
        const { data, error } = await supabase.auth.getUser()
        if (error) throw error
        setUser(data.user)
        setAuthStatus('ready')
      })
      .catch((error) => {
        console.error('Attendly authentication failed:', error)
        setAuthStatus('error')
      })
  }

  function navigate(section: Section) {
    const destination: Section = section === 'promos' && adminAccess !== true ? 'home' : section
    const routes: Record<Section, string> = {
      home: '/',
      attendance: '/attendance',
      studymate: '/studymate',
      'lecture-notes': '/lecture-notes',
      plans: '/plans',
      settings: '/settings',
      promos: '/admin/promos',
    }

    const nextPath = routes[destination]

    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath)
    }

    setActive(destination)
    setStudyMateChatOpen(false)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  async function startTrial() {
    setStartingTrial(true)
    setSubscriptionError('')

    try {
      const { data, error } = await supabase.functions.invoke(
        'manage-subscription',
        {
          body: { action: 'start_trial' },
        },
      )

      if (error) throw error

      if (!data?.success || !data.subscription) {
        throw new Error(
          data?.error || 'Could not start your free trial.',
        )
      }

      setSubscription(data.subscription)
    } catch (error) {
      console.error('Trial activation failed:', error)

      setSubscriptionError(
        error instanceof Error
          ? error.message
          : 'Could not start your free trial. Please try again.',
      )
    } finally {
      setStartingTrial(false)
    }
  }

  async function previewPromo(interval: BillingInterval, promoCode: string) {
    const { data, error } = await supabase.functions.invoke('preview-promo', {
      body: {
        billingInterval: interval,
        promoCode: promoCode.trim(),
      },
    })

    if (error) {
      let message = error.message
      const response = (error as { context?: unknown }).context

      if (response instanceof Response) {
        const payload = await response.clone().json().catch(() => null)
        if (typeof payload?.error === 'string') {
          message = payload.error
        }
      }

      throw new Error(message)
    }

    if (
      !data?.success ||
      typeof data.promo_code !== 'string' ||
      !Number.isInteger(data.original_amount_kobo) ||
      !Number.isInteger(data.discount_amount_kobo) ||
      !Number.isInteger(data.final_amount_kobo)
    ) {
      throw new Error(data?.error || 'Could not check this promo code.')
    }

    return {
      promo_code: data.promo_code,
      original_amount_kobo: data.original_amount_kobo,
      discount_amount_kobo: data.discount_amount_kobo,
      final_amount_kobo: data.final_amount_kobo,
    }
  }

  async function startPayment(interval: BillingInterval, promoCode = '') {
    setPurchasingInterval(interval)
    setSubscriptionError('')

    try {
      const { data, error } = await supabase.functions.invoke(
        'initialize-payment',
        {
          body: {
            billingInterval: interval,
            promoCode: promoCode.trim() || null,
          },
        },
      )

      if (error) {
        let message = error.message
        const response = (error as { context?: unknown }).context

        if (response instanceof Response) {
          const payload = await response.clone().json().catch(() => null)
          if (typeof payload?.error === 'string') {
            message = payload.error
          }
        }

        throw new Error(message)
      }

      if (
        !data?.success ||
        typeof data.authorization_url !== 'string' ||
        !data.authorization_url.startsWith('https://')
      ) {
        throw new Error(
          data?.error || 'Could not initialize your payment. Please try again.',
        )
      }

      window.location.assign(data.authorization_url)
    } catch (error) {
      console.error('Payment initialization failed:', error)

      setSubscriptionError(
        error instanceof Error
          ? error.message
          : 'Could not start payment. Please try again.',
      )
      setPurchasingInterval(null)
    }
  }

  function retrySubscriptionCheck() {
    setSubscriptionError('')
    setSubscriptionRefresh((value) => value + 1)
  }

  if (authStatus === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFD]">
        <div className="flex flex-col items-center">
          <div className="mb-5 h-10 w-10 animate-spin rounded-full border-[3px] border-[#DCE7FA] border-t-[#2563EB]" />
          <p className="text-sm font-semibold text-[#172F59]">
            Getting Attendly ready...
          </p>
          <p className="mt-2 text-xs text-[#8993A5]">
            Just a moment
          </p>
        </div>
      </div>
    )
  }

  if (authStatus === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFD] px-6">
        <div className="w-full max-w-sm text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8EEF8] text-[#2563EB]">
            <Sparkles size={25} />
          </div>

          <h1 className="mt-6 text-xl font-bold text-[#172F59]">
            Couldn't connect to Attendly
          </h1>

          <p className="mt-3 text-sm leading-6 text-[#7B8494]">
            We couldn't prepare your session. Check your internet
            connection and try again.
          </p>

          <button
            type="button"
            onClick={retryAuthentication}
            className="mt-7 rounded-xl bg-[#2563EB] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#1D4ED8]"
          >
            Try again
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      <SplashScreen />

      {user && !isGuest && subscription?.status === 'trialing' &&
        subscription.trialEndsAt && isFutureDate(subscription.trialEndsAt) && (
          <TrialReminder
            userId={user.id}
            trialEndsAt={subscription.trialEndsAt}
            onViewPlans={() => navigate('plans')}
          />
        )}

      <PlatformShell
        active={active}
        onNavigate={navigate}
        immersive={active === 'studymate' && studyMateChatOpen}
        showPromos={adminAccess === true}
        profileName={
          typeof user?.user_metadata?.full_name === 'string'
            ? user.user_metadata.full_name
            : typeof user?.user_metadata?.name === 'string'
              ? user.user_metadata.name
              : ''
        }
        isGuest={isGuest}
      >
        {active === 'home' && <Home onNavigate={navigate} />}

        {/* Attendance remains free for every student. */}
        {active === 'attendance' && <Attendance />}

        {/* StudyMate requires an active Premium subscription or trial. */}
        {active === 'studymate' && (
          hasPremiumAccess ? (
            <StudyMate onChatModeChange={setStudyMateChatOpen} />
          ) : (
            <PremiumAccess
              isGuest={isGuest}
              loading={!isGuest && subscriptionLoading}
              starting={startingTrial}
              purchasing={purchasingInterval}
              subscription={subscription}
              error={subscriptionError}
              onCreateAccount={() => navigate('settings')}
              onStartTrial={startTrial}
              onPurchase={startPayment}
              onRetry={retrySubscriptionCheck}
            />
          )
        )}

        {/* Lecture Notes also requires Premium access. */}
        {active === 'lecture-notes' && (
          hasPremiumAccess ? (
            <LectureNotes
              onExportToStudyMate={() => navigate('studymate')}
            />
          ) : (
            <PremiumAccess
              isGuest={isGuest}
              loading={!isGuest && subscriptionLoading}
              starting={startingTrial}
              purchasing={purchasingInterval}
              subscription={subscription}
              error={subscriptionError}
              onCreateAccount={() => navigate('settings')}
              onStartTrial={startTrial}
              onPurchase={startPayment}
              onRetry={retrySubscriptionCheck}
            />
          )
        )}

        {active === 'plans' && (
          <PlansBilling
            isGuest={isGuest}
            loading={!isGuest && subscriptionLoading}
            starting={startingTrial}
            purchasing={purchasingInterval}
            subscription={subscription}
            error={subscriptionError}
            onCreateAccount={() => navigate('settings')}
            onStartTrial={startTrial}
            onPurchase={startPayment}
            onPreviewPromo={previewPromo}
            onRetry={retrySubscriptionCheck}
            onBack={() => navigate('settings')}
          />
        )}

        {active === 'settings' && (
          <AccountSettings
            onBack={() => navigate('home')}
            showPromos={adminAccess === true}
            onOpenPromos={() => navigate('promos')}
            onOpenPlans={() => navigate('plans')}
          />
        )}

        {active === 'promos' && adminAccess === true && (
          <PromoManagement onBack={() => navigate('settings')} />
        )}
      </PlatformShell>
    </>
  )
}

function AccountSettings({
  onBack,
  showPromos,
  onOpenPromos,
  onOpenPlans,
}: {
  onBack: () => void
  showPromos: boolean
  onOpenPromos: () => void
  onOpenPlans: () => void
}) {
  const [user, setUser] = useState<User | null>(null)
  const [mode, setMode] = useState<AccountMode>('register')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const isGuest = user?.is_anonymous === true

  useEffect(() => {
    let mounted = true

    async function loadUser() {
      const { data, error } = await supabase.auth.getUser()

      if (!mounted) return

      if (error) {
        setError(error.message)
      } else {
        setUser(data.user)
      }

      setLoading(false)
    }

    loadUser()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
    })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  function switchMode(nextMode: AccountMode) {
    setMode(nextMode)
    setEmail('')
    setPassword('')
    setError('')
    setMessage('')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setSubmitting(true)
    setError('')
    setMessage('')

    const normalizedEmail = email.trim().toLowerCase()

    try {
      if (mode === 'register' && isGuest) {
        // Upgrade the existing guest account without changing its user ID.
        const { data, error: updateError } =
          await supabase.auth.updateUser({
            email: normalizedEmail,
            password,
          })

        if (updateError) throw updateError

        if (data.user) setUser(data.user)

        setMessage(
          'Your account has been created successfully. You can now start your Premium trial.',
        )
      } else if (mode === 'register') {
        const { data, error: signUpError } =
          await supabase.auth.signUp({
            email: normalizedEmail,
            password,
          })

        if (signUpError) throw signUpError

        if (data.user) setUser(data.user)

        setMessage(
          'Registration submitted. Check your email if confirmation is required.',
        )
      } else {
        const { data, error: loginError } =
          await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password,
          })

        if (loginError) throw loginError

        setUser(data.user)
        setMessage('Welcome back to Attendly!')
      }

      setPassword('')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleLogout() {
    const confirmed = window.confirm(
      'Log out of your Attendly account? You can still use Attendance as a guest.',
    )

    if (!confirmed) return

    setSubmitting(true)
    setError('')
    setMessage('')

    try {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) throw signOutError

      const { data, error: guestError } =
        await supabase.auth.signInAnonymously()

      if (guestError) throw guestError

      setUser(data.user)
      setMessage('You are now using Attendly as a guest.')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to log out. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-5 pb-12 pt-8 sm:px-8 lg:px-12 lg:pt-12">
      <button
        type="button"
        onClick={onBack}
        className="mb-8 flex w-fit items-center gap-2 text-sm font-semibold text-[#697386] transition hover:text-[#172F59]"
      >
        <ArrowLeft size={17} />
        Back to Home
      </button>

      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#172F59]">
          Account Settings
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#7B8494]">
          Manage your Attendly account and keep your learning journey saved.
        </p>
      </div>

      <button
        type="button"
        onClick={onOpenPlans}
        className="mt-6 flex w-full items-center justify-between rounded-2xl border border-[#E3E9F2] bg-white p-5 text-left transition hover:border-[#2563EB] hover:bg-[#F8FAFF]"
      >
        <span>
          <span className="block text-sm font-semibold text-[#172F59]">
            Plans & Billing
          </span>
          <span className="mt-1 block text-xs text-[#7B8494]">
            View your Premium plan, trial and payment details.
          </span>
        </span>
        <span className="text-lg text-[#2563EB]">→</span>
      </button>

      {showPromos && (
        <button
          type="button"
          onClick={onOpenPromos}
          className="mt-6 flex w-full items-center justify-between rounded-2xl border border-[#E3E9F2] bg-white p-5 text-left transition hover:border-[#2563EB] hover:bg-[#F8FAFF]"
        >
          <span>
            <span className="block text-sm font-semibold text-[#172F59]">
              Promo Management
            </span>
            <span className="mt-1 block text-xs text-[#7B8494]">
              Create and manage Attendly promo codes.
            </span>
          </span>
          <span className="text-lg text-[#2563EB]">→</span>
        </button>
      )}

      {loading ? (
        <div className="mt-8 rounded-2xl border border-[#E8EDF5] bg-white p-8 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-[3px] border-[#DCE7FA] border-t-[#2563EB]" />
          <p className="mt-3 text-sm text-[#7B8494]">
            Loading account...
          </p>
        </div>
      ) : (
        <div className="mt-8 grid gap-6">
          <section className="rounded-2xl border border-[#E8EDF5] bg-white p-6 shadow-sm sm:p-8">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF4FF] text-[#2563EB]">
                <UserRound size={23} />
              </div>

              <div>
                <h2 className="font-bold text-[#172F59]">
                  Your account
                </h2>
                <p className="mt-1 text-xs text-[#8993A5]">
                  {isGuest ? 'Guest account' : 'Registered account'}
                </p>
              </div>
            </div>

            {user && (
              <div className="mt-6 rounded-xl bg-[#F8FAFD] p-4">
                <p className="text-xs font-medium text-[#8993A5]">
                  Email address
                </p>
                <p className="mt-1 break-all text-sm font-semibold text-[#172F59]">
                  {user.email || 'Not connected'}
                </p>
              </div>
            )}

            {isGuest ? (
              <>
                <div className="mt-5 rounded-xl border border-[#DCE9FF] bg-[#F4F8FF] p-4">
                  <p className="text-sm font-semibold text-[#2455A6]">
                    Save your learning progress
                  </p>
                  <p className="mt-2 text-sm leading-6 text-[#637895]">
                    Create an account to keep your StudyMate documents,
                    notes and learning history connected to your account
                    when you return on another device.
                  </p>
                </div>

                <div className="mt-6 flex gap-2 rounded-xl bg-[#F3F5F9] p-1">
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className={`flex-1 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                      mode === 'register'
                        ? 'bg-white text-[#2563EB] shadow-sm'
                        : 'text-[#7B8494]'
                    }`}
                  >
                    Create account
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className={`flex-1 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                      mode === 'login'
                        ? 'bg-white text-[#2563EB] shadow-sm'
                        : 'text-[#7B8494]'
                    }`}
                  >
                    Log in
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                  <div>
                    <label className="mb-2 block text-sm font-semibold text-[#344054]">
                      Email address
                    </label>

                    <div className="relative">
                      <Mail
                        size={18}
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98A2B3]"
                      />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-xl border border-[#E1E7F0] bg-white py-3 pl-11 pr-4 text-sm text-[#172F59] outline-none transition placeholder:text-[#AAB2BF] focus:border-[#2563EB] focus:ring-4 focus:ring-[#2563EB]/10"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-semibold text-[#344054]">
                      Password
                    </label>

                    <div className="relative">
                      <Lock
                        size={18}
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98A2B3]"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        autoComplete={
                          mode === 'register'
                            ? 'new-password'
                            : 'current-password'
                        }
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={
                          mode === 'register'
                            ? 'At least 8 characters'
                            : 'Enter your password'
                        }
                        className="w-full rounded-xl border border-[#E1E7F0] bg-white py-3 pl-11 pr-4 text-sm text-[#172F59] outline-none transition placeholder:text-[#AAB2BF] focus:border-[#2563EB] focus:ring-4 focus:ring-[#2563EB]/10"
                      />
                    </div>
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-xl bg-red-50 p-3 text-sm leading-6 text-red-600"
                    >
                      {error}
                    </p>
                  )}

                  {message && (
                    <p
                      role="status"
                      className="flex gap-2 rounded-xl bg-green-50 p-3 text-sm leading-6 text-green-700"
                    >
                      <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
                      {message}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-[#2563EB] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting
                      ? 'Please wait...'
                      : mode === 'register'
                        ? 'Create my account'
                        : 'Log in to Attendly'}
                  </button>
                </form>
              </>
            ) : (
              <>
                <div className="mt-5 flex items-center gap-2 rounded-xl bg-green-50 p-4 text-sm text-green-700">
                  <CheckCircle2 size={19} />
                  Your account is connected.
                </div>

                {message && (
                  <p role="status" className="mt-4 text-sm text-green-700">
                    {message}
                  </p>
                )}

                {error && (
                  <p role="alert" className="mt-4 text-sm text-red-600">
                    {error}
                  </p>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleLogout}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-[#E5EAF1] px-5 py-3 text-sm font-semibold text-[#475467] transition hover:bg-[#F8FAFD] disabled:opacity-60"
                >
                  <LogOut size={17} />
                  {submitting ? 'Please wait...' : 'Log out'}
                </button>
              </>
            )}
          </section>

          <p className="text-center text-xs leading-6 text-[#A0A7B2]">
            Your Attendance access remains free. Your saved learning
            content stays associated with your account.
          </p>
        </div>
      )}

      <footer className="mt-12 pb-3 text-center text-xs text-[#A0A7B2]">
        ï¿½ 2026 Attendly ï¿½ A JML.DEV Product
      </footer>
    </div>
  )
}

function getSection(pathname: string): Section {
  switch (pathname) {
    case '/attendance':
      return 'attendance'
    case '/studymate':
      return 'studymate'
    case '/lecture-notes':
      return 'lecture-notes'
    case '/plans':
      return 'plans'
    case '/settings':
      return 'settings'
    case '/admin/promos':
      return 'promos'
    default:
      return 'home'
  }
}

export default App











