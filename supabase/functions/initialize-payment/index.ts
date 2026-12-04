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
    const paystackSecretKey = Deno.env.get('PAYSTACK_SECRET_KEY')
    const appUrl =
      Deno.env.get('APP_URL') ||
      'https://attendly-hazel-five.vercel.app'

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
        { error: 'Create an account before purchasing Premium.' },
        403,
      )
    }

    const body = await req.json()
    const billingInterval = body?.billingInterval

    if (
      billingInterval !== 'monthly' &&
      billingInterval !== 'yearly'
    ) {
      return jsonResponse({ error: 'Invalid billing plan.' }, 400)
    }

    const suppliedPromoCode = body?.promoCode

    if (
      suppliedPromoCode !== undefined &&
      suppliedPromoCode !== null &&
      typeof suppliedPromoCode !== 'string'
    ) {
      return jsonResponse({ error: 'Invalid promo code.' }, 400)
    }

    const promoCode =
      typeof suppliedPromoCode === 'string'
        ? suppliedPromoCode.trim().toUpperCase()
        : null

    if (promoCode && promoCode.length > 32) {
      return jsonResponse({ error: 'Invalid promo code.' }, 400)
    }

    const reference = `ATT-${crypto.randomUUID()}`

    // The database validates the promo, calculates the discount,
    // creates the transaction and reserves the promo slot atomically.
    const { data: prepared, error: prepareError } = await admin.rpc(
      'prepare_paystack_payment',
      {
        p_user_id: user.id,
        p_reference: reference,
        p_billing_interval: billingInterval,
        p_promo_code: promoCode || null,
      },
    )

    if (prepareError || !prepared?.success) {
      console.error('Payment preparation failed:', prepareError)

      const message = prepareError?.message || ''

      const promoErrors = [
        'Invalid or inactive promo code',
        'This promo code is not active yet',
        'This promo code has expired',
        'You have already used this promo code',
        'This promo code has reached its redemption limit',
        'This discount cannot be applied to this plan',
      ]

      const matchingPromoError = promoErrors.find((item) =>
        message.includes(item),
      )

      if (matchingPromoError) {
        return jsonResponse({ error: matchingPromoError }, 400)
      }

      if (message.includes('idx_promo_one_active_reservation_per_user')) {
        return jsonResponse(
          {
            error:
              'You already have a checkout in progress with this promo code.',
          },
          409,
        )
      }

      return jsonResponse(
        { error: 'Could not prepare your payment. Please try again.' },
        500,
      )
    }

    const amount = Number(prepared.amount_kobo)
    const transactionId = prepared.transaction_id

    if (
      !transactionId ||
      !Number.isSafeInteger(amount) ||
      amount < 100
    ) {
      console.error('Invalid payment preparation response:', prepared)

      return jsonResponse(
        { error: 'Could not prepare your payment. Please try again.' },
        500,
      )
    }

    const callbackUrl = `${appUrl.replace(/\/$/, '')}/?payment=callback`

    // If this request has a network error or times out, leave the
    // transaction pending. We cannot assume Paystack did not initialize it.
    const paystackResponse = await fetch(
      'https://api.paystack.co/transaction/initialize',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${paystackSecretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: user.email,
          amount,
          currency: 'NGN',
          reference,
          callback_url: callbackUrl,
          metadata: {
            user_id: user.id,
            billing_interval: billingInterval,
            promo_code: prepared.promo_code || null,
            custom_fields: [
              {
                display_name: 'Attendly plan',
                variable_name: 'attendly_plan',
                value: billingInterval,
              },
              ...(prepared.promo_code
                ? [
                    {
                      display_name: 'Promo code',
                      variable_name: 'promo_code',
                      value: prepared.promo_code,
                    },
                  ]
                : []),
            ],
          },
        }),
      },
    )

    const paystackResult = await paystackResponse.json()

    if (
      !paystackResponse.ok ||
      !paystackResult?.status ||
      !paystackResult?.data?.authorization_url
    ) {
      console.error('Paystack initialization failed:', paystackResult)

      await admin
        .from('payment_transactions')
        .update({
          status: 'failed',
          gateway_response: JSON.stringify(paystackResult),
        })
        .eq('id', transactionId)
        .eq('user_id', user.id)
        .eq('status', 'pending')

      // Release the promo slot after an explicit initialization failure.
      const { error: releaseError } = await admin.rpc(
        'release_promo_reservation',
        {
          p_transaction_id: transactionId,
          p_user_id: user.id,
          p_new_status: 'failed',
        },
      )

      if (releaseError) {
        console.error('Promo reservation release failed:', releaseError)
      }

      return jsonResponse(
        { error: 'Could not start checkout. Please try again.' },
        502,
      )
    }

    const { error: updateError } = await admin
      .from('payment_transactions')
      .update({
        gateway_response: JSON.stringify({
          message: paystackResult.message,
          access_code: paystackResult.data.access_code,
        }),
      })
      .eq('id', transactionId)
      .eq('user_id', user.id)

    if (updateError) {
      // Checkout was initialized successfully. Keep the transaction and
      // reservation intact so verification/webhook can still process it.
      console.error('Could not save Paystack access code:', updateError)
    }

    return jsonResponse({
      success: true,
      authorization_url: paystackResult.data.authorization_url,
      reference,
      amount_kobo: amount,
      original_amount_kobo: prepared.original_amount_kobo,
      discount_amount_kobo: prepared.discount_amount_kobo,
      promo_code: prepared.promo_code || null,
    })
  } catch (error) {
    console.error('Initialize payment error:', error)

    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Could not initialize payment.',
      },
      500,
    )
  }
})
