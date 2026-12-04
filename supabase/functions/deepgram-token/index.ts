
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  })

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405)
  }

  try {
    const authorization = req.headers.get("Authorization")

    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Authentication required." }, 401)
    }

    const token = authorization.slice(7)

    const supabaseUrl = Deno.env.get("SUPABASE_URL")
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    const deepgramApiKey = Deno.env.get("DEEPGRAM_API_KEY")

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !deepgramApiKey) {
      return jsonResponse(
        { error: "Server configuration is incomplete." },
        500,
      )
    }

    const supabase = createClient(supabaseUrl, anonKey)

    const { data: authData, error: authError } =
      await supabase.auth.getUser(token)

    if (authError || !authData.user) {
      return jsonResponse({ error: "Invalid or expired session." }, 401)
    }

    if (authData.user.is_anonymous || !authData.user.email) {
      return jsonResponse({
        error: "Create an account to access Premium lecture recording.",
        code: "PREMIUM_REQUIRED",
      }, 403)
    }

    const entitlementAdmin: any = createClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    )

    const { data: subscription, error: subscriptionError } =
      await entitlementAdmin
        .from("user_subscriptions")
        .select("status, trial_ends_at, current_period_end")
        .eq("user_id", authData.user.id)
        .maybeSingle()

    if (subscriptionError) {
      console.error("Premium access check failed:", subscriptionError)
      return jsonResponse({
        error: "We couldn't verify your Premium access. Please try again.",
      }, 500)
    }

    const now = Date.now()

    const trialAccess =
      subscription !== null &&
      subscription?.status === "trialing" &&
      !!subscription?.trial_ends_at &&
      Number.isFinite(Date.parse(subscription.trial_ends_at)) &&
      Date.parse(subscription.trial_ends_at) > now

    const paidAccess =
      subscription !== null &&
      ["active", "cancelled", "past_due"].includes(subscription?.status) &&
      !!subscription?.current_period_end &&
      Number.isFinite(Date.parse(subscription.current_period_end)) &&
      Date.parse(subscription.current_period_end) > now

    if (!trialAccess && !paidAccess) {
      return jsonResponse({
        error: "Your Premium access is inactive or has expired. Start your free trial or choose a Premium plan to continue.",
        code: "PREMIUM_REQUIRED",
      }, 403)
    }
    const deepgramResponse = await fetch(
      "https://api.deepgram.com/v1/auth/grant",
      {
        method: "POST",
        headers: {
          Authorization: `Token ${deepgramApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ttl_seconds: 60,
        }),
      },
    )

    if (!deepgramResponse.ok) {
  const deepgramError = await deepgramResponse.text()

  console.error(
    "Deepgram token generation failed:",
    deepgramResponse.status,
    deepgramError.slice(0, 1000),
  )

  return jsonResponse(
    { error: "Unable to establish transcription access." },
    502,
  )
}

    const result = await deepgramResponse.json()

    if (!result.access_token) {
      return jsonResponse(
        { error: "Deepgram returned an invalid token." },
        502,
      )
    }

    return jsonResponse({
      access_token: result.access_token,
      expires_in: result.expires_in,
    })
  } catch (error) {
    console.error("Deepgram token error:", error)

    return jsonResponse(
      { error: "An unexpected server error occurred." },
      500,
    )
  }
})
