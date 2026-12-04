import { createClient } from "@supabase/supabase-js"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })

function parseModelJson(value: string): unknown {
  const cleaned = value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")

  return JSON.parse(cleaned)
}

async function generateKeyterms(
  courseName: string,
  lectureTopic: string,
  apiKey: string,
  preferredModel: string,
): Promise<string[]> {
  const prompt = `
You are helping improve speech recognition for a university lecture.

Generate up to 20 important technical vocabulary terms that a lecturer
is likely to say when teaching this subject.

COURSE: ${JSON.stringify(courseName)}
LECTURE TOPIC: ${JSON.stringify(lectureTopic)}

Requirements:
- Consider the course and topic together.
- Include relevant technical terms, names, acronyms, and terminology.
- Include terms that speech recognition might otherwise mishear.
- Use concise words or short phrases.
- Do not generate generic everyday words.
- Do not assume the course is Computer Science.
- Return valid JSON only in this exact format:
{"keyterms":["term one","term two"]}
`

  const models = [...new Set([preferredModel, "gemini-3.5-flash-lite"])]

  let lastError = "Unable to generate lecture vocabulary."

  for (const model of models) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: "application/json",
              maxOutputTokens: 1024,
            },
          }),
          signal: AbortSignal.timeout(20000),
        },
      )

      const payload = await response.json().catch(() => null)

      if (!response.ok) {
        lastError = payload?.error?.message ||
          `Gemini returned HTTP ${response.status}.`
        continue
      }

      const text = payload?.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text || "")
        .join("")
        .trim()

      if (!text) {
        throw new Error("Gemini returned an empty response.")
      }

      const parsed = parseModelJson(text) as {
        keyterms?: unknown
      }

      if (!Array.isArray(parsed.keyterms)) {
        throw new Error("Gemini returned an invalid vocabulary list.")
      }

      const keyterms = [
        ...new Set(
          parsed.keyterms
            .filter((term): term is string => typeof term === "string")
            .map((term) => term.trim())
            .filter((term) => term.length > 0 && term.length <= 80),
        ),
      ].slice(0, 20)

      return keyterms
    } catch (error) {
      lastError = error instanceof Error
        ? error.message
        : "Lecture vocabulary generation failed."
    }
  }

  throw new Error(lastError)
}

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

    const token = authorization.slice(7).trim()
    const supabaseUrl = Deno.env.get("SUPABASE_URL")
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY")
    const geminiModel = Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash"

    if (!supabaseUrl || !anonKey || !geminiApiKey) {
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

    // Require a registered account for Premium lecture vocabulary.
    if (authData.user.is_anonymous || !authData.user.email) {
      return jsonResponse({
        error: "Create an account to access Lecture Notes Premium.",
        code: "PREMIUM_REQUIRED",
      }, 403)
    }

    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

    if (!serviceRoleKey) {
      throw new Error("Premium access verification is not configured.")
    }

    // Verify Premium entitlement directly from the database.
    const entitlementAdmin = createClient(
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

    const body = await req.json().catch(() => null)

    const courseName = typeof body?.courseName === "string"
      ? body.courseName.trim()
      : ""

    const lectureTopic = typeof body?.lectureTopic === "string"
      ? body.lectureTopic.trim()
      : ""

    if (
      courseName.length > 120 ||
      lectureTopic.length > 120
    ) {
      return jsonResponse(
        { error: "Course name and lecture topic must be under 120 characters." },
        400,
      )
    }

    if (!courseName && !lectureTopic) {
      return jsonResponse(
        { error: "Enter a course name or lecture topic." },
        400,
      )
    }

    const keyterms = await generateKeyterms(
      courseName,
      lectureTopic,
      geminiApiKey,
      geminiModel,
    )

    return jsonResponse({ keyterms })
  } catch (error) {
    console.error("generate-lecture-keyterms failed:", error)

    return jsonResponse(
      { error: "Unable to prepare lecture vocabulary. Please try again." },
      500,
    )
  }
})


