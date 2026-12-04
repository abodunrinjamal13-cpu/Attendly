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
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

type PromoBody = {
  action?: string
  code?: string
  autoGenerate?: boolean
  discountType?: 'percentage' | 'fixed'
  discountValue?: number
  startsAt?: string | null
  expiresAt?: string | null
  maxRedemptions?: number | null
  isActive?: boolean
  id?: string
}

function generateCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return 'ATTENDLY' + Array.from(bytes, (byte) =>
    alphabet[byte % alphabet.length],
  ).join('')
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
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
    const adminUserId = Deno.env.get('ATTENDLY_ADMIN_USER_ID')

    if (!supabaseUrl || !serviceRoleKey || !adminUserId) {
      console.error('Promo management configuration is incomplete.')
      return jsonResponse({ error: 'Service unavailable.' }, 500)
    }

    const authorization = req.headers.get('Authorization')
    if (!authorization?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Authentication required.' }, 401)
    }

    const token = authorization.slice(7).trim()
    if (!token) {
      return jsonResponse({ error: 'Invalid access token.' }, 401)
    }

    let body: PromoBody
    try {
      body = await req.json()
    } catch {
      return jsonResponse({ error: 'Invalid request body.' }, 400)
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: authData, error: authError } =
      await admin.auth.getUser(token)

    if (authError || !authData.user) {
      return jsonResponse({ error: 'Invalid or expired session.' }, 401)
    }

    if (
      authData.user.is_anonymous ||
      authData.user.id !== adminUserId
    ) {
      return jsonResponse({ error: 'Admin access required.' }, 403)
    }

    if (body.action === 'list') {
      const { data, error } = await admin
        .from('promo_codes')
        .select('*')
        .order('created_at', { ascending: false })

      if (error) throw error

      return jsonResponse({ success: true, promos: data })
    }

    if (body.action === 'create') {
      const discountType = body.discountType
      const discountValue = body.discountValue

      if (
        discountType !== 'percentage' &&
        discountType !== 'fixed'
      ) {
        return jsonResponse({ error: 'Invalid discount type.' }, 400)
      }

      if (
        !Number.isSafeInteger(discountValue) ||
        !discountValue ||
        discountValue < 1 ||
        (discountType === 'percentage' && discountValue > 99)
      ) {
        return jsonResponse({ error: 'Invalid discount value. Percentage discounts must be between 1 and 99.' }, 400)
      }

      const maxRedemptions = body.maxRedemptions ?? null
      if (
        maxRedemptions !== null &&
        (!Number.isSafeInteger(maxRedemptions) || maxRedemptions < 1)
      ) {
        return jsonResponse({ error: 'Invalid redemption limit.' }, 400)
      }

      if (body.startsAt && !validDate(body.startsAt)) {
        return jsonResponse({ error: 'Invalid start date.' }, 400)
      }

      if (body.expiresAt && !validDate(body.expiresAt)) {
        return jsonResponse({ error: 'Invalid expiry date.' }, 400)
      }

      if (
        body.startsAt &&
        body.expiresAt &&
        Date.parse(body.expiresAt) <= Date.parse(body.startsAt)
      ) {
        return jsonResponse({ error: 'Expiry must be after the start date.' }, 400)
      }

      const code = body.autoGenerate
        ? generateCode()
        : typeof body.code === 'string'
          ? body.code.trim().toUpperCase()
          : ''

      if (!/^[A-Z0-9_-]{4,32}$/.test(code)) {
        return jsonResponse({ error: 'Enter a code containing 4–32 letters, numbers, hyphens or underscores.' }, 400)
      }

      const { data, error } = await admin
        .from('promo_codes')
        .insert({
          code,
          discount_type: discountType,
          discount_value: discountValue,
          starts_at: body.startsAt ?? null,
          expires_at: body.expiresAt ?? null,
          max_redemptions: maxRedemptions,
          is_active: true,
        })
        .select('*')
        .single()

      if (error?.code === '23505') {
        return jsonResponse({ error: 'That promo code already exists. Try another code.' }, 409)
      }

      if (error) throw error

      return jsonResponse({ success: true, promo: data }, 201)
    }

    if (body.action === 'update') {
      if (
        typeof body.id !== 'string' ||
        !/^[0-9a-f-]{36}$/i.test(body.id)
      ) {
        return jsonResponse({ error: 'Invalid promo ID.' }, 400)
      }

      const updates: Record<string, unknown> = {}

      if (body.isActive !== undefined) {
        if (typeof body.isActive !== 'boolean') {
          return jsonResponse({ error: 'Invalid active status.' }, 400)
        }
        updates.is_active = body.isActive
      }

      if (body.expiresAt !== undefined) {
        if (body.expiresAt !== null && !validDate(body.expiresAt)) {
          return jsonResponse({ error: 'Invalid expiry date.' }, 400)
        }
        updates.expires_at = body.expiresAt
      }

      if (body.maxRedemptions !== undefined) {
        if (
          body.maxRedemptions !== null &&
          (!Number.isSafeInteger(body.maxRedemptions) ||
            body.maxRedemptions < 1)
        ) {
          return jsonResponse({ error: 'Invalid redemption limit.' }, 400)
        }
        updates.max_redemptions = body.maxRedemptions
      }

      if (Object.keys(updates).length === 0) {
        return jsonResponse({ error: 'No valid changes supplied.' }, 400)
      }

      updates.updated_at = new Date().toISOString()

      const { data, error } = await admin
        .from('promo_codes')
        .update(updates)
        .eq('id', body.id)
        .select('*')
        .maybeSingle()

      if (error) throw error
      if (!data) return jsonResponse({ error: 'Promo code not found.' }, 404)

      return jsonResponse({ success: true, promo: data })
    }

    if (body.action === 'delete') {
      if (
        typeof body.id !== 'string' ||
        !/^[0-9a-f-]{36}$/i.test(body.id)
      ) {
        return jsonResponse({ error: 'Invalid promo ID.' }, 400)
      }

      const { data, error } = await admin
        .from('promo_codes')
        .update({
          is_active: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', body.id)
        .select('*')
        .maybeSingle()

      if (error) throw error
      if (!data) return jsonResponse({ error: 'Promo code not found.' }, 404)

      return jsonResponse({ success: true, promo: data })
    }

    return jsonResponse({ error: 'Invalid promo action.' }, 400)
  } catch (error) {
    console.error('Promo management error:', error)
    return jsonResponse(
      { error: 'Could not manage promo codes. Please try again.' },
      500,
    )
  }
})
