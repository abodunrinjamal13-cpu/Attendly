import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('Promo service is not configured.')
    }

    const authorization = req.headers.get('Authorization')

    if (!authorization?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Authentication required.' }, 401)
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const {
      data: { user },
      error: authError,
    } = await admin.auth.getUser(authorization.slice(7))

    if (authError || !user || user.is_anonymous || !user.email) {
      return jsonResponse(
        { error: 'Create an account before using a promo code.' },
        403,
      )
    }

    const body = await req.json()
    const interval = body?.billingInterval
    const suppliedCode = body?.promoCode

    if (interval !== 'monthly' && interval !== 'yearly') {
      return jsonResponse({ error: 'Invalid billing plan.' }, 400)
    }

    if (typeof suppliedCode !== 'string') {
      return jsonResponse({ error: 'Enter a valid promo code.' }, 400)
    }

    const code = suppliedCode.trim().toUpperCase()

    if (!code || code.length > 32) {
      return jsonResponse({ error: 'Enter a valid promo code.' }, 400)
    }

    const now = new Date()
    const nowIso = now.toISOString()

    const { data: promo, error: promoError } = await admin
      .from('promo_codes')
      .select(
        'id, code, discount_type, discount_value, starts_at, expires_at, max_redemptions, redemption_count, is_active',
      )
      .eq('code', code)
      .maybeSingle()

    if (promoError) throw promoError

    if (!promo) {
      return jsonResponse({ error: 'This promo code does not exist.' }, 404)
    }

    if (!promo.is_active) {
      return jsonResponse({ error: 'This promo code is no longer active.' }, 400)
    }

    if (promo.starts_at && new Date(promo.starts_at) > now) {
      return jsonResponse({ error: 'This promo code is not active yet.' }, 400)
    }

    if (promo.expires_at && new Date(promo.expires_at) <= now) {
      return jsonResponse({ error: 'This promo code has expired.' }, 400)
    }

    const { data: redemption, error: redemptionError } = await admin
      .from('promo_redemptions')
      .select('id')
      .eq('promo_code_id', promo.id)
      .eq('user_id', user.id)
      .maybeSingle()

    if (redemptionError) throw redemptionError

    if (redemption) {
      return jsonResponse(
        { error: 'You have already used this promo code.' },
        400,
      )
    }

    const { data: reservation, error: reservationError } = await admin
      .from('promo_reservations')
      .select('id')
      .eq('promo_code_id', promo.id)
      .eq('user_id', user.id)
      .eq('status', 'reserved')
      .maybeSingle()

    if (reservationError) throw reservationError

    if (reservation) {
      return jsonResponse(
        { error: 'You already have a checkout in progress with this promo code.' },
        409,
      )
    }

    if (promo.max_redemptions !== null) {
      const [
        { count: redemptionCount, error: countRedemptionError },
        { count: reservationCount, error: countReservationError },
      ] = await Promise.all([
        admin
          .from('promo_redemptions')
          .select('id', { count: 'exact', head: true })
          .eq('promo_code_id', promo.id),
        admin
          .from('promo_reservations')
          .select('id', { count: 'exact', head: true })
          .eq('promo_code_id', promo.id)
          .eq('status', 'reserved'),
      ])

      if (countRedemptionError) throw countRedemptionError
      if (countReservationError) throw countReservationError

      const used = Math.max(
        Number(promo.redemption_count ?? 0),
        redemptionCount ?? 0,
      ) + (reservationCount ?? 0)

      if (used >= promo.max_redemptions) {
        return jsonResponse(
          { error: 'This promo code has reached its redemption limit.' },
          400,
        )
      }
    }

    const originalAmount = interval === 'monthly' ? 150000 : 1500000

    let discountAmount = 0

    if (promo.discount_type === 'percentage') {
      if (
        !Number.isInteger(promo.discount_value) ||
        promo.discount_value < 1 ||
        promo.discount_value > 99
      ) {
        return jsonResponse({ error: 'This promo code has an invalid discount.' }, 400)
      }

      discountAmount = Math.round(
        (originalAmount * promo.discount_value) / 100,
      )
    } else if (promo.discount_type === 'fixed') {
      if (
        !Number.isInteger(promo.discount_value) ||
        promo.discount_value < 1
      ) {
        return jsonResponse({ error: 'This promo code has an invalid discount.' }, 400)
      }

      discountAmount = promo.discount_value * 100
    } else {
      return jsonResponse({ error: 'This promo code has an invalid discount.' }, 400)
    }

    const finalAmount = originalAmount - discountAmount

    if (finalAmount < 100) {
      return jsonResponse(
        { error: 'This promo code gives an invalid final price.' },
        400,
      )
    }

    return jsonResponse({
      success: true,
      promo_code: promo.code,
      billing_interval: interval,
      original_amount_kobo: originalAmount,
      discount_amount_kobo: discountAmount,
      final_amount_kobo: finalAmount,
      discount_type: promo.discount_type,
      discount_value: promo.discount_value,
      checked_at: nowIso,
    })
  } catch (error) {
    console.error('Promo preview failed:', error)
    return jsonResponse(
      { error: error instanceof Error ? error.message : 'Could not check this promo code.' },
      500,
    )
  }
})
