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

const PRICES = {
  monthly: 150000,
  yearly: 1500000,
} as const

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
    const paystackSecretKey = Deno.env.get('PAYSTACK_SECRET_KEY')

    if (!supabaseUrl || !serviceRoleKey || !paystackSecretKey) {
      throw new Error('Payment service is not configured.')
    }

    const authorization = req.headers.get('Authorization')

    if (!authorization?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Authentication required.' }, 401)
    }

    const accessToken = authorization.slice(7)

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const {
      data: { user },
      error: authError,
    } = await admin.auth.getUser(accessToken)

    if (authError || !user || user.is_anonymous || !user.email) {
      return jsonResponse(
        { error: 'A registered account is required.' },
        403,
      )
    }

    const body = await req.json()
    const reference =
      typeof body?.reference === 'string'
        ? body.reference.trim()
        : ''

    if (!reference || reference.length > 150) {
      return jsonResponse({ error: 'Invalid payment reference.' }, 400)
    }

    const { data: transaction, error: transactionError } = await admin
      .from('payment_transactions')
      .select(
        'id, user_id, reference, amount_kobo, currency, billing_interval, status, metadata',
      )
      .eq('reference', reference)
      .eq('user_id', user.id)
      .maybeSingle()

    if (transactionError) {
      console.error('Transaction lookup failed:', transactionError)
      return jsonResponse({ error: 'Could not verify payment.' }, 500)
    }

    if (!transaction) {
      return jsonResponse({ error: 'Payment transaction not found.' }, 404)
    }

    const interval = transaction.billing_interval as keyof typeof PRICES

    if (interval !== 'monthly' && interval !== 'yearly') {
      return jsonResponse({ error: 'Invalid transaction plan.' }, 400)
    }

    const expectedOriginalAmount = PRICES[interval]
    const transactionMetadata =
      (transaction.metadata ?? {}) as Record<string, unknown>

    const originalAmount = Number(
      transactionMetadata.original_amount_kobo ?? expectedOriginalAmount,
    )

    const discountAmount = Number(
      transactionMetadata.discount_amount_kobo ?? 0,
    )

    const transactionAmount = Number(transaction.amount_kobo)
    const promoCodeId =
      typeof transactionMetadata.promo_code_id === 'string'
        ? transactionMetadata.promo_code_id
        : null

    const promoCode =
      typeof transactionMetadata.promo_code === 'string'
        ? transactionMetadata.promo_code
        : null

    if (
      transaction.currency !== 'NGN' ||
      !Number.isSafeInteger(transactionAmount) ||
      !Number.isSafeInteger(originalAmount) ||
      !Number.isSafeInteger(discountAmount) ||
      originalAmount !== expectedOriginalAmount ||
      discountAmount < 0 ||
      transactionAmount !== originalAmount - discountAmount ||
      transactionAmount < 100 ||
      (discountAmount > 0 && !promoCodeId) ||
      (promoCodeId && discountAmount <= 0)
    ) {
      return jsonResponse(
        { error: 'Transaction discount details do not match.' },
        400,
      )
    }

    if (!['pending', 'successful'].includes(transaction.status)) {
      return jsonResponse(
        { error: 'This payment is no longer eligible for verification.' },
        409,
      )
    }

    const paystackResponse = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${paystackSecretKey}`,
          'Content-Type': 'application/json',
        },
      },
    )

    const paystackResult = await paystackResponse.json()
    const payment = paystackResult?.data

    if (!paystackResponse.ok || !paystackResult?.status || !payment) {
      console.error('Paystack verification request failed:', paystackResult)

      return jsonResponse(
        { error: 'Could not confirm payment with Paystack. Please retry.' },
        502,
      )
    }

    // Confirm the gateway response belongs to this exact transaction.
    if (
      payment.reference !== reference ||
      Number(payment.amount) !== transactionAmount ||
      payment.currency !== 'NGN'
    ) {
      return jsonResponse(
        { error: 'Verified payment details do not match.' },
        400,
      )
    }

    if (
      payment.metadata?.user_id !== user.id ||
      payment.metadata?.billing_interval !== interval
    ) {
      return jsonResponse(
        { error: 'Payment ownership could not be confirmed.' },
        403,
      )
    }

    if (
      promoCode &&
      payment.metadata?.promo_code !== promoCode
    ) {
      return jsonResponse(
        { error: 'Payment promo details could not be confirmed.' },
        400,
      )
    }

    // Only release a reservation when Paystack explicitly confirms
    // that this exact payment failed or was abandoned.
    if (
      payment.status === 'failed' ||
      payment.status === 'abandoned'
    ) {
      const { error: releaseError } = await admin.rpc(
        'release_promo_reservation',
        {
          p_transaction_id: transaction.id,
          p_user_id: user.id,
          p_new_status: payment.status,
        },
      )

      if (releaseError) {
        console.error('Payment reservation release failed:', releaseError)

        return jsonResponse(
          { error: 'Payment failed, but checkout cleanup needs a retry.' },
          500,
        )
      }

      return jsonResponse(
        {
          success: false,
          error: 'Paystack confirms this payment was not successful.',
        },
        402,
      )
    }

    if (payment.status !== 'success') {
      return jsonResponse(
        {
          success: false,
          error: 'Paystack has not confirmed this payment as successful.',
        },
        402,
      )
    }

    const paidAt = payment.paid_at
      ? new Date(payment.paid_at)
      : new Date()

    if (!Number.isFinite(paidAt.getTime())) {
      return jsonResponse({ error: 'Invalid payment date.' }, 400)
    }

    // Atomically record the successful payment, consume the promo
    // reservation and activate Premium.
    const { data: activation, error: activationError } = await admin.rpc(
      'activate_paystack_subscription',
      {
        p_transaction_id: transaction.id,
        p_user_id: user.id,
        p_billing_interval: interval,
        p_paid_at: paidAt.toISOString(),
        p_gateway_response: payment,
      },
    )

    if (activationError || !activation?.success) {
      console.error('Subscription activation failed:', activationError)

      return jsonResponse(
        {
          success: false,
          payment_verified: true,
          error:
            'Payment was verified, but Premium activation needs a retry. Please try again.',
        },
        500,
      )
    }

    const { data: subscription, error: subscriptionError } = await admin
      .from('user_subscriptions')
      .select(
        'status, billing_interval, current_period_end, trial_ends_at',
      )
      .eq('user_id', user.id)
      .single()

    if (subscriptionError) {
      console.error('Subscription lookup failed:', subscriptionError)

      return jsonResponse(
        {
          error:
            'Payment was processed, but Premium status could not be loaded.',
        },
        500,
      )
    }

    return jsonResponse({
      success: true,
      message: 'Payment verified. Premium is now active.',
      already_processed: activation.already_processed === true,
      subscription,
    })
  } catch (error) {
    console.error('Verify payment error:', error)

    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Could not verify payment.',
      },
      500,
    )
  }
})
