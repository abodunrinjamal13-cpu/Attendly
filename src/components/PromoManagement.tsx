import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  TicketPercent,
  Plus,
  RefreshCw,
  Copy,
  Check,
  Power,
  CalendarDays,
  Users,
  Tag,
  Sparkles,
} from 'lucide-react'
import { supabase } from '../lib/supabase'

type Promo = {
  id: string
  code: string
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  starts_at: string | null
  expires_at: string | null
  max_redemptions: number | null
  redemption_count: number
  is_active: boolean
  created_at: string
}

type DiscountType = 'percentage' | 'fixed'

function formatDate(value: string | null) {
  if (!value) return 'No expiry'
  return new Date(value).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function promoStatus(promo: Promo) {
  const now = Date.now()

  if (!promo.is_active) return 'Inactive'
  if (promo.starts_at && new Date(promo.starts_at).getTime() > now) {
    return 'Scheduled'
  }
  if (promo.expires_at && new Date(promo.expires_at).getTime() <= now) {
    return 'Expired'
  }
  if (
    promo.max_redemptions !== null &&
    promo.redemption_count >= promo.max_redemptions
  ) {
    return 'Limit reached'
  }
  return 'Active'
}

export default function PromoManagement({ onBack }: { onBack: () => void }) {
  const [promos, setPromos] = useState<Promo[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [autoGenerate, setAutoGenerate] = useState(true)
  const [code, setCode] = useState('')
  const [discountType, setDiscountType] = useState<DiscountType>('percentage')
  const [discountValue, setDiscountValue] = useState('10')
  const [startsAt, setStartsAt] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [unlimited, setUnlimited] = useState(true)
  const [maxRedemptions, setMaxRedemptions] = useState('100')
  const [copiedCode, setCopiedCode] = useState('')

  const invoke = useCallback(async (body: Record<string, unknown>) => {
    const { data, error: invokeError } = await supabase.functions.invoke(
      'manage-promos',
      { body },
    )

    if (invokeError) {
      let message = invokeError.message
      const context = invokeError.context

      if (context instanceof Response) {
        try {
          const payload = await context.clone().json()
          if (typeof payload.error === 'string') message = payload.error
        } catch {
          // Keep the original invocation error.
        }
      }

      throw new Error(message || 'Promo request failed.')
    }

    if (data?.error) throw new Error(data.error)
    return data
  }, [])

  const loadPromos = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const data = await invoke({ action: 'list' })
      setPromos(Array.isArray(data.promos) ? data.promos : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load promo codes.')
    } finally {
      setLoading(false)
    }
  }, [invoke])

  useEffect(() => {
    void loadPromos()
  }, [loadPromos])

  async function createPromo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    setNotice('')

    try {
      const value = Number(discountValue)
      if (!Number.isSafeInteger(value) || value < 1) {
        throw new Error('Enter a valid whole-number discount.')
      }

      if (discountType === 'percentage' && value > 99) {
        throw new Error('Percentage discounts must be between 1 and 99.')
      }

      const limit = unlimited ? null : Number(maxRedemptions)
      if (!unlimited && (!Number.isSafeInteger(limit) || (limit ?? 0) < 1)) {
        throw new Error('Enter a valid redemption limit.')
      }

      if (startsAt && expiresAt && new Date(expiresAt) <= new Date(startsAt)) {
        throw new Error('Expiry must be after the start date.')
      }

      await invoke({
        action: 'create',
        autoGenerate,
        code: autoGenerate ? undefined : code.trim().toUpperCase(),
        discountType,
        discountValue: value,
        startsAt: startsAt ? new Date(startsAt).toISOString() : null,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        maxRedemptions: limit,
      })

      setCode('')
      setDiscountValue('10')
      setStartsAt('')
      setExpiresAt('')
      setNotice('Promo code created successfully.')
      await loadPromos()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create promo code.')
    } finally {
      setSubmitting(false)
    }
  }

  async function togglePromo(promo: Promo) {
    setError('')
    setNotice('')

    try {
      await invoke({
        action: 'update',
        id: promo.id,
        isActive: !promo.is_active,
      })
      setNotice(`${promo.code} ${promo.is_active ? 'deactivated' : 'activated'}.`)
      await loadPromos()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update promo code.')
    }
  }

  async function copyCode(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedCode(value)
      window.setTimeout(() => setCopiedCode(''), 1800)
    } catch {
      setError('Could not copy this code. Please copy it manually.')
    }
  }

  const activeCount = promos.filter((promo) => promoStatus(promo) === 'Active').length
  const totalRedemptions = promos.reduce(
    (total, promo) => total + promo.redemption_count,
    0,
  )

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-6 lg:px-8">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="mb-8 flex w-fit items-center gap-2 text-sm font-semibold text-[#697386] transition hover:text-[#172F59]"
          >
            <ArrowLeft size={17} />
            Back to Settings
          </button>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[#2563EB]">
            <TicketPercent size={17} />
            ADMINISTRATION
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#172033] sm:text-3xl">
            Promo Management
          </h1>
          <p className="mt-2 max-w-xl text-sm text-[#697386]">
            Create and manage discount codes for Attendly Premium.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadPromos()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-[#E1E6EF] bg-white px-4 py-2.5 text-sm font-semibold text-[#344054] hover:bg-[#F8FAFC] disabled:opacity-50"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="mb-5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          {notice}
        </div>
      )}

      <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E8ECF3] bg-white p-5">
          <div className="flex items-center gap-2 text-sm text-[#748094]">
            <Tag size={16} /> Total codes
          </div>
          <p className="mt-3 text-3xl font-bold text-[#172033]">{promos.length}</p>
        </div>
        <div className="rounded-2xl border border-[#E8ECF3] bg-white p-5">
          <div className="flex items-center gap-2 text-sm text-[#748094]">
            <Sparkles size={16} /> Active codes
          </div>
          <p className="mt-3 text-3xl font-bold text-[#172033]">{activeCount}</p>
        </div>
        <div className="rounded-2xl border border-[#E8ECF3] bg-white p-5">
          <div className="flex items-center gap-2 text-sm text-[#748094]">
            <Users size={16} /> Total redemptions
          </div>
          <p className="mt-3 text-3xl font-bold text-[#172033]">{totalRedemptions}</p>
        </div>
      </div>

      <section className="mb-9 rounded-2xl border border-[#E8ECF3] bg-white p-5 sm:p-6">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF3FD] text-[#2563EB]">
            <Plus size={20} />
          </div>
          <div>
            <h2 className="font-bold text-[#172033]">Create a promo code</h2>
            <p className="mt-0.5 text-xs text-[#8791A2]">Configure the discount and redemption rules.</p>
          </div>
        </div>

        <form onSubmit={createPromo} className="space-y-5">
          <div>
            <label className="mb-2 block text-sm font-semibold text-[#344054]">Code generation</label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAutoGenerate(true)}
                className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${
                  autoGenerate ? 'bg-[#2563EB] text-white' : 'bg-[#F2F4F7] text-[#475467]'
                }`}
              >
                Auto-generate
              </button>
              <button
                type="button"
                onClick={() => setAutoGenerate(false)}
                className={`rounded-xl px-4 py-2.5 text-sm font-semibold ${
                  !autoGenerate ? 'bg-[#2563EB] text-white' : 'bg-[#F2F4F7] text-[#475467]'
                }`}
              >
                Enter manually
              </button>
            </div>
            {!autoGenerate && (
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                maxLength={32}
                required
                placeholder="e.g. WELCOME20"
                className="mt-3 w-full rounded-xl border border-[#DCE2EB] px-4 py-3 text-sm uppercase outline-none focus:border-[#2563EB] sm:max-w-md"
              />
            )}
            {autoGenerate && (
              <p className="mt-2 text-xs text-[#8791A2]">A unique Attendly code will be generated automatically.</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-semibold text-[#344054]">Discount type</label>
              <select
                value={discountType}
                onChange={(event) => setDiscountType(event.target.value as DiscountType)}
                className="w-full rounded-xl border border-[#DCE2EB] bg-white px-4 py-3 text-sm outline-none focus:border-[#2563EB]"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="fixed">Fixed amount (₦)</option>
              </select>
            </div>
            <div>
              <label className="mb-2 block text-sm font-semibold text-[#344054]">
                {discountType === 'percentage' ? 'Discount percentage' : 'Discount amount (naira)'}
              </label>
              <input
                type="number"
                min="1"
                max={discountType === 'percentage' ? 99 : undefined}
                step="1"
                required
                value={discountValue}
                onChange={(event) => setDiscountValue(event.target.value)}
                className="w-full rounded-xl border border-[#DCE2EB] px-4 py-3 text-sm outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-semibold text-[#344054]">
                Start date <span className="font-normal text-[#98A2B3]">(optional)</span>
              </label>
              <input
                type="datetime-local"
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
                className="w-full rounded-xl border border-[#DCE2EB] px-3 py-3 text-sm outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm font-semibold text-[#344054]">
                Expiry date <span className="font-normal text-[#98A2B3]">(optional)</span>
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(event) => setExpiresAt(event.target.value)}
                className="w-full rounded-xl border border-[#DCE2EB] px-3 py-3 text-sm outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 text-sm font-semibold text-[#344054]">
              <input
                type="checkbox"
                checked={unlimited}
                onChange={(event) => setUnlimited(event.target.checked)}
                className="h-4 w-4 accent-[#2563EB]"
              />
              Unlimited redemptions
            </label>
            {!unlimited && (
              <input
                type="number"
                min="1"
                step="1"
                required
                value={maxRedemptions}
                onChange={(event) => setMaxRedemptions(event.target.value)}
                placeholder="Maximum redemptions"
                className="mt-3 w-full rounded-xl border border-[#DCE2EB] px-4 py-3 text-sm outline-none focus:border-[#2563EB] sm:max-w-md"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <Plus size={17} />
            {submitting ? 'Creating code...' : 'Create promo code'}
          </button>
        </form>
      </section>

      <section>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#172033]">Existing promo codes</h2>
            <p className="mt-1 text-xs text-[#8791A2]">Review usage and control each promotion.</p>
          </div>
          <span className="rounded-full bg-[#EEF3FD] px-3 py-1 text-xs font-semibold text-[#2563EB]">
            {promos.length} codes
          </span>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-[#E8ECF3] bg-white p-8 text-center text-sm text-[#8791A2]">
            Loading promo codes...
          </div>
        ) : promos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D8DFEA] bg-white p-10 text-center">
            <TicketPercent className="mx-auto mb-3 text-[#98A2B3]" size={30} />
            <p className="font-semibold text-[#344054]">No promo codes yet</p>
            <p className="mt-1 text-sm text-[#8791A2]">Create your first promotion above.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {promos.map((promo) => {
              const status = promoStatus(promo)
              const isActive = status === 'Active'
              return (
                <article key={promo.id} className="rounded-2xl border border-[#E8ECF3] bg-white p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-all font-bold tracking-wide text-[#172033]">{promo.code}</span>
                        <button
                          type="button"
                          onClick={() => void copyCode(promo.code)}
                          aria-label={`Copy ${promo.code}`}
                          className="rounded-lg p-1.5 text-[#8791A2] hover:bg-[#F2F4F7] hover:text-[#2563EB]"
                        >
                          {copiedCode === promo.code ? <Check size={16} /> : <Copy size={16} />}
                        </button>
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          isActive
                            ? 'bg-green-50 text-green-700'
                            : status === 'Scheduled'
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-[#F2F4F7] text-[#667085]'
                        }`}>
                          {status}
                        </span>
                      </div>
                      <p className="mt-2 text-sm font-semibold text-[#2563EB]">
                        {promo.discount_type === 'percentage'
                          ? `${promo.discount_value}% off`
                          : `₦${promo.discount_value.toLocaleString('en-NG')} off`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void togglePromo(promo)}
                      disabled={status === 'Expired' || status === 'Limit reached'}
                      className="inline-flex items-center gap-2 rounded-xl border border-[#E1E6EF] px-3 py-2 text-xs font-semibold text-[#475467] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Power size={14} />
                      {promo.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#F0F2F5] pt-4 text-xs sm:grid-cols-3">
                    <div>
                      <p className="text-[#98A2B3]">Redemptions</p>
                      <p className="mt-1 font-semibold text-[#344054]">
                        {promo.redemption_count}
                        {promo.max_redemptions === null ? ' / Unlimited' : ` / ${promo.max_redemptions}`}
                      </p>
                    </div>
                    <div>
                      <p className="flex items-center gap-1 text-[#98A2B3]"><CalendarDays size={12} /> Expires</p>
                      <p className="mt-1 font-semibold text-[#344054]">{formatDate(promo.expires_at)}</p>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <p className="text-[#98A2B3]">Created</p>
                      <p className="mt-1 font-semibold text-[#344054]">{formatDate(promo.created_at)}</p>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
