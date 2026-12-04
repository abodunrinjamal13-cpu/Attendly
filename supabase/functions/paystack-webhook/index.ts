import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, paystack-signature, x-paystack-signature',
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

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function createHmac(
  secret: string,
  message: string,
): Promise<string> {
  const encoder = new TextEncoder()

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  )

  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(message),
  )

  return toHex(new Uint8Array(signature))
}

function safeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false

  let difference = 0

  for (let i = 0; i < a.length; i++) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }

  return difference === 0
}

async function verifyNewSignature(
  rawBody: string,
  header: string,
  secret: string,
): Promise<boolean> {
  let timestamp: number | null = null
  const signatures: string[] = []

  for (const part of header.split(',')) {
    const separator = part.indexOf('=')
    if (separator === -1) continue

    const key = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()

    if (key === 't') {
      if (timestamp !== null || !/^\d+$/.test(value)) {
        return false
      }

      timestamp = Number(value)
    }

    if (key === 'v1') {
      const colon = value.indexOf(':')
      if (colon === -1) continue

      signatures.push(value.slice(colon + 1))
    }
  }

  if (timestamp === null || signatures.length === 0) {
    return false
  }

  const currentTime = Math.floor(Date.now() / 1000)

  if (Math.abs(currentTime - timestamp) > 300) {
    return false
  }

  const expected = await createHmac(
    secret,
    `${timestamp}.${rawBody}`,
  )

  return signatures.some(
    (signature) =>
      /^[a-f0-9]{128}$/.test(signature) &&
      safeCompare(expected, signature),
  )
}

async function verifyLegacySignature(
  rawBody: string,
  signature: string,
  secret: string,
): Promise<boolean> {
  if (!/^[a-f0-9]{128}$/i.test(signature)) {
    return false
  }

  const expected = await createHmac(secret, rawBody)

  return safeCompare(expected, signature.toLowerCase())
}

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
    const webhookSecret = Deno.env.get('PAYSTACK_WEBHOOK_SECRET')

    if (!supabaseUrl || !serviceRoleKey || !paystackSecretKey) {
      console.error('Webhook service configuration is incomplete.')
      return jsonResponse({ error: 'Webhook service unavailable.' }, 500)
    }

    if (!webhookSecret) {
      console.error('PAYSTACK_WEBHOOK_SECRET is not configured.')
      return jsonResponse({ error: 'Webhook signing secret missing.' }, 500)
    }

    // Read the exact body Paystack sent before parsing JSON.
    const rawBody = await req.text()

    const newSignature = req.headers.get('Paystack-Signature')
    const legacySignature = req.headers.get('x-paystack-signature')

    let signatureValid = false

    if (newSignature) {
      signatureValid = await verifyNewSignature(
        rawBody,
        newSignature,
        webhookSecret,
      )
    } else if (legacySignature) {
      signatureValid = await verifyLegacySignature(
        rawBody,
        legacySignature,
        paystackSecretKey,
      )
    }

    if (!signatureValid) {
      return jsonResponse({ error: 'Invalid webhook signature.' }, 401)
    }

    let event: {
      event?: string
      data?: {
        reference?: string
      }
    }

    try {
      event = JSON.parse(rawBody)
    } catch {
      return jsonResponse({ error: 'Invalid webhook payload.' }, 400)
    }

    if (event.event !== 'charge.success') {
      return jsonResponse({ received: true })
    }

    const reference = event.data?.reference

    if (!reference || typeof reference !== 'string') {
      return jsonResponse({ error: 'Missing payment reference.' }, 400)
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const { data: transaction, error: transactionError } = await admin
      .from('payment_transactions')
      .select(
        'id, user_id, reference, amount_kobo, currency, billing_interval, status, metadata',
      )
      .eq('reference', reference)
      .maybeSingle()

    if (transactionError) {
      console.error('Webhook transaction lookup failed:', transactionError)
      return jsonResponse({ error: 'Transaction lookup failed.' }, 500)
    }

    if (!transaction) {
      console.warn('Webhook reference not found:', reference)
      return jsonResponse({ received: true })
    }

    const interval = transaction.billing_interval as keyof typeof PRICES

    if (interval !== 'monthly' && interval !== 'yearly') {
      return jsonResponse({ error: 'Invalid transaction plan.' }, 400)
    }

    if (!['pending', 'successful'].includes(transaction.status)) {
      return jsonResponse({ error: 'Transaction is not eligible.' }, 409)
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

    // Validate the original plan price and discount arithmetic.
    if (
      transaction.currency !== 'NGN' ||
      !Number.isSafeInteger(transactionAmount) ||
      !Number.isSafeInteger(originalAmount) ||
      !Number.isSafeInteger(discountAmount) ||
      originalAmount !== expectedOriginalAmount ||
      discountAmount < 0 ||
      transactionAmount < 100 ||
      transactionAmount !== originalAmount - discountAmount ||
      (discountAmount > 0 && (!promoCodeId || !promoCode)) ||
      (discountAmount === 0 && (promoCodeId !== null || promoCode !== null))
    ) {
      console.error('Database payment details mismatch:', reference)
      return jsonResponse({ error: 'Transaction details mismatch.' }, 400)
    }

    // Confirm the payment independently with Paystack.
    const verificationResponse = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${paystackSecretKey}`,
          'Content-Type': 'application/json',
        },
      },
    )

    const verification = await verificationResponse.json()
    const payment = verification?.data

    if (
      !verificationResponse.ok ||
      !verification?.status ||
      payment?.status !== 'success' ||
      payment?.reference !== reference ||
      Number(payment?.amount) !== transactionAmount ||
      payment?.currency !== 'NGN' ||
      payment?.metadata?.user_id !== transaction.user_id ||
      payment?.metadata?.billing_interval !== interval ||
      (payment?.metadata?.promo_code ?? null) !== promoCode
    ) {
      console.error('Paystack payment verification failed:', reference)
      return jsonResponse({ error: 'Payment could not be verified.' }, 400)
    }

    const paidAt = payment.paid_at
      ? new Date(payment.paid_at)
      : new Date()

    if (!Number.isFinite(paidAt.getTime())) {
      return jsonResponse({ error: 'Invalid payment date.' }, 400)
    }

    // Atomically record the payment, redeem the promo and activate Premium.
    const { data: activation, error: activationError } = await admin.rpc(
      'activate_paystack_subscription',
      {
        p_transaction_id: transaction.id,
        p_user_id: transaction.user_id,
        p_billing_interval: interval,
        p_paid_at: paidAt.toISOString(),
        p_gateway_response: payment,
      },
    )

    if (activationError || !activation?.success) {
      console.error('Webhook Premium activation failed:', activationError)
      return jsonResponse({ error: 'Premium activation failed.' }, 500)
    }

    return jsonResponse({
      received: true,
      success: true,
      activation,
    })
  } catch (error) {
    console.error('Paystack webhook error:', error)

    return jsonResponse(
      { error: 'Could not process Paystack webhook.' },
      500,
    )
  }
})
