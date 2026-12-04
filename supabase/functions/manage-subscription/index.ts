
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type SubscriptionRecord = {
  id: string
  user_id: string
  plan_code: string
  status: string
  billing_interval: string | null
  trial_started_at: string | null
  trial_ends_at: string | null
  current_period_start: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean
}

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })

function isDateExpired(value: string | null) {
  if (!value) return false

  const timestamp = new Date(value).getTime()

  return Number.isFinite(timestamp) && timestamp <= Date.now()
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

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('Server configuration is missing.')
    }

    const authorization = req.headers.get('Authorization')

    if (!authorization?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Authentication required.' }, 401)
    }

    const accessToken = authorization.slice(7).trim()

    if (!accessToken) {
      return jsonResponse({ error: 'Invalid access token.' }, 401)
    }

    let body: { action?: string }

    try {
      body = await req.json()
    } catch {
      return jsonResponse({ error: 'Invalid request body.' }, 400)
    }

    const action = body.action

    if (action !== 'get_status' && action !== 'start_trial') {
      return jsonResponse({ error: 'Invalid subscription action.' }, 400)
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    // Validate the actual user behind the supplied access token.
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(accessToken)

    if (authError || !user) {
      return jsonResponse({ error: 'Invalid or expired session.' }, 401)
    }

    if (user.is_anonymous || !user.email) {
      return jsonResponse(
        { error: 'Create a registered account before accessing Premium.' },
        403,
      )
    }

    // Store the validated user ID for use in nested functions.
    const userId: string = user.id

    async function findSubscription(): Promise<SubscriptionRecord | null> {
      const { data, error } = await supabase
        .from('user_subscriptions')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle()

      if (error) {
        console.error('Subscription lookup failed:', error.message)
        throw new Error('Could not check your subscription.')
      }

      return data as SubscriptionRecord | null
    }

    async function updateSubscriptionStatus(
      subscription: SubscriptionRecord,
      status: string,
    ): Promise<SubscriptionRecord> {
      const { data, error } = await supabase
        .from('user_subscriptions')
        .update({
          status,
          updated_at: new Date().toISOString(),
        })
        .eq('id', subscription.id)
        .eq('status', subscription.status)
        .select('*')
        .maybeSingle()

      if (error) {
        console.error('Subscription status update failed:', error.message)
        throw new Error('Could not update your subscription status.')
      }

      // Another request may have updated the subscription first.
      if (!data) {
        const refreshed = await findSubscription()

        if (!refreshed) {
          throw new Error('Could not retrieve your subscription.')
        }

        return refreshed
      }

      return data as SubscriptionRecord
    }

    async function normalizeSubscription(
      subscription: SubscriptionRecord,
    ): Promise<SubscriptionRecord> {
      // Expire a trial only when its valid end date has passed.
      if (
        subscription.status === 'trialing' &&
        subscription.trial_ends_at &&
        isDateExpired(subscription.trial_ends_at)
      ) {
        return await updateSubscriptionStatus(subscription, 'expired')
      }

      // Active, cancelled and past-due users retain access until
      // their valid billing period end date.
      if (
        ['active', 'cancelled', 'past_due'].includes(subscription.status) &&
        subscription.current_period_end &&
        isDateExpired(subscription.current_period_end)
      ) {
        return await updateSubscriptionStatus(subscription, 'expired')
      }

      return subscription
    }

    function subscriptionResponse(
      subscription: SubscriptionRecord | null,
    ) {
      return {
        success: true,
        subscription: subscription
          ? {
              id: subscription.id,
              planCode: subscription.plan_code,
              status: subscription.status,
              billingInterval: subscription.billing_interval,
              trialStartedAt: subscription.trial_started_at,
              trialEndsAt: subscription.trial_ends_at,
              currentPeriodStart: subscription.current_period_start,
              currentPeriodEnd: subscription.current_period_end,
              cancelAtPeriodEnd: subscription.cancel_at_period_end,
            }
          : null,
      }
    }

    // Checking status NEVER starts a trial.
    if (action === 'get_status') {
      let subscription = await findSubscription()

      if (subscription) {
        subscription = await normalizeSubscription(subscription)
      }

      return jsonResponse(subscriptionResponse(subscription))
    }

    // A trial can only be created by an explicit start_trial request.
    let subscription = await findSubscription()

    if (!subscription) {
      const startedAt = new Date()
      const endsAt = new Date(
        startedAt.getTime() + 5 * 24 * 60 * 60 * 1000,
      )

      const { data: newSubscription, error: insertError } =
        await supabase
          .from('user_subscriptions')
          .insert({
            user_id: userId,
            plan_code: 'premium',
            status: 'trialing',
            trial_started_at: startedAt.toISOString(),
            trial_ends_at: endsAt.toISOString(),
          })
          .select('*')
          .single()

      if (insertError) {
        // A concurrent request may have created the trial.
        if (insertError.code !== '23505') {
          console.error('Trial creation failed:', insertError.message)
          throw new Error('Could not start your Premium trial.')
        }

        subscription = await findSubscription()

        if (!subscription) {
          throw new Error('Could not retrieve your subscription.')
        }
      } else {
        subscription = newSubscription as SubscriptionRecord
      }
    }

    // Never restart an expired trial or overwrite an existing paid plan.
    subscription = await normalizeSubscription(subscription)

    return jsonResponse(subscriptionResponse(subscription))
  } catch (error) {
    console.error('Manage subscription error:', error)

    return jsonResponse(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Something went wrong. Please try again.',
      },
      500,
    )
  }
})
