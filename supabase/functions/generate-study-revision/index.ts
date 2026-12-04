import { createClient } from "@supabase/supabase-js"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })

type RevisionType = "flashcards" | "multiple_choice" | "theory" | "mixed"

type GeneratedQuestion = {
  question_type: "flashcard" | "multiple_choice" | "short_answer"
  question: string
  options: string[]
  correct_answer: string
  explanation: string
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function parseModelJson(value: string): unknown {
  const cleaned = value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
  return JSON.parse(cleaned)
}

function buildPrompt(
  documentTitle: string,
  sourceText: string,
  resourceType: RevisionType,
  questionCount: number,
) {
  const typeInstructions: Record<RevisionType, string> = {
    flashcards:
      'Every item must have question_type "flashcard". Put a concise prompt in question and its answer in correct_answer. options must be an empty array.',
    multiple_choice:
      'Every item must have question_type "multiple_choice". Provide exactly four plausible options as strings. correct_answer must exactly match one option.',
    theory:
      'Every item must have question_type "short_answer". Put a clear theory or short-answer prompt in question and a model answer in correct_answer. options must be an empty array.',
    mixed:
      'Create a balanced mix of multiple_choice and short_answer items. Multiple-choice items need exactly four options and correct_answer must exactly match one option. Short-answer items need an empty options array.',
  }

  return `You are an expert university study-material author.
Create revision material using ONLY the supplied source text. Do not add facts that are not supported by the source. If the source does not contain enough information, create fewer repetitive questions rather than inventing content.

DOCUMENT: ${documentTitle}
REVISION TYPE: ${resourceType}
NUMBER OF ITEMS: ${questionCount}

REQUIREMENTS:
- ${typeInstructions[resourceType]}
- Questions must test understanding, not just copy long passages.
- Answers must be accurate, clear, and grounded in the source.
- Keep each question focused on one learning objective.
- explanation may briefly explain why an answer is correct; use an empty string if unnecessary.
- Return valid JSON only, with no markdown fences or commentary.
- The JSON must have this exact shape:
{
  "title": "Short descriptive revision-set title",
  "questions": [
    {
      "question_type": "flashcard | multiple_choice | short_answer",
      "question": "Question or flashcard front",
      "options": [],
      "correct_answer": "Answer or model answer",
      "explanation": "Brief explanation or empty string"
    }
  ]
}

SOURCE TEXT:
${sourceText}`
}

async function generateWithGemini(
  prompt: string,
  apiKey: string,
  preferredModel: string,
) {
  const models = [...new Set([preferredModel, "gemini-3.5-flash-lite"])]

  let lastError = "The AI provider could not generate revision materials."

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
              temperature: 0.35,
              responseMimeType: "application/json",
              maxOutputTokens: 8192,
            },
          }),
          signal: AbortSignal.timeout(55000),
        },
      )

      const payload = await response.json().catch(() => null)

      if (!response.ok) {
        const providerMessage =
          payload?.error?.message || `Gemini returned HTTP ${response.status}.`
        lastError = providerMessage
        if (response.status === 404 && model !== models[models.length - 1]) {
          continue
        }
        throw new Error(providerMessage)
      }

      const text = payload?.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text || "")
        .join("")
        .trim()

      if (!text) {
        throw new Error("The AI returned an empty revision response.")
      }

      return parseModelJson(text)
    } catch (error) {
      lastError =
        error instanceof Error ? error.message : "AI generation failed."
      if (model === models[models.length - 1]) break
    }
  }

  throw new Error(lastError)
}

function validateGenerated(
  value: unknown,
  resourceType: RevisionType,
  requestedCount: number,
): { title: string; questions: GeneratedQuestion[] } {
  if (!value || typeof value !== "object") {
    throw new Error("The AI returned an invalid revision format.")
  }

  const record = value as Record<string, unknown>
  const title =
    typeof record.title === "string" && record.title.trim()
      ? record.title.trim().slice(0, 160)
      : "StudyMate revision set"

  if (!Array.isArray(record.questions)) {
    throw new Error("The AI did not return a question list.")
  }

  const expectedType =
    resourceType === "flashcards"
      ? "flashcard"
      : resourceType === "multiple_choice"
        ? "multiple_choice"
        : resourceType === "theory"
          ? "short_answer"
          : null

  const questions: GeneratedQuestion[] = record.questions
    .slice(0, requestedCount)
    .map((item) => {
      if (!item || typeof item !== "object") {
        throw new Error("The AI returned a malformed question.")
      }

      const question = item as Record<string, unknown>
      const questionType = question.question_type
      const prompt = typeof question.question === "string"
        ? question.question.trim()
        : ""
      const answer = typeof question.correct_answer === "string"
        ? question.correct_answer.trim()
        : ""
      const explanation = typeof question.explanation === "string"
        ? question.explanation.trim()
        : ""
      const options = Array.isArray(question.options)
        ? question.options.filter((option): option is string =>
            typeof option === "string" && option.trim().length > 0
          ).map((option) => option.trim()).slice(0, 4)
        : []

      if (!prompt || !answer) {
        throw new Error("The AI returned a question without an answer.")
      }

      if (
        questionType !== "flashcard" &&
        questionType !== "multiple_choice" &&
        questionType !== "short_answer"
      ) {
        throw new Error("The AI returned an unsupported question type.")
      }

      if (expectedType && questionType !== expectedType) {
        throw new Error("The AI returned a question type that does not match the selected revision type.")
      }

      if (questionType === "multiple_choice") {
        if (options.length !== 4 || !options.includes(answer)) {
          throw new Error("A multiple-choice question has invalid options or answer.")
        }
      }

      return {
        question_type: questionType,
        question: prompt.slice(0, 4000),
        options,
        correct_answer: answer.slice(0, 8000),
        explanation: explanation.slice(0, 4000),
      }
    })

  if (questions.length < Math.min(5, requestedCount)) {
    throw new Error("The source did not produce enough reliable revision questions. Try another document.")
  }

  return { title, questions }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405)
  }

  try {
    const authorization = request.headers.get("Authorization")
    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Please sign in and try again." }, 401)
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY")
    const geminiModel = Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash"

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !geminiApiKey) {
      throw new Error("The revision service is not configured.")
    }

    const token = authorization.slice("Bearer ".length).trim()
    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: userData, error: authError } = await authClient.auth.getUser()
    if (authError || !userData.user) {
      return jsonResponse({ error: "Your session is invalid. Please sign in again." }, 401)
    }

    // Require a registered account for Premium revision generation.
    if (userData.user.is_anonymous || !userData.user.email) {
      return jsonResponse({
        error: "Create an account to access StudyMate Premium.",
        code: "PREMIUM_REQUIRED",
      }, 403)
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
        .eq("user_id", userData.user.id)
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

    const body = await request.json().catch(() => null)
    const documentId = body?.documentId
    const resourceType = body?.resourceType as RevisionType
    const questionCount = Number(body?.questionCount ?? 10)

    if (typeof documentId !== "string" || !UUID_PATTERN.test(documentId)) {
      return jsonResponse({ error: "A valid source document is required." }, 400)
    }

    const allowedTypes: RevisionType[] = [
      "flashcards",
      "multiple_choice",
      "theory",
      "mixed",
    ]

    if (!allowedTypes.includes(resourceType)) {
      return jsonResponse({ error: "Choose a valid revision type." }, 400)
    }

    if (!Number.isInteger(questionCount) || questionCount < 5 || questionCount > 20) {
      return jsonResponse({ error: "Choose between 5 and 20 questions." }, 400)
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: document, error: documentError } = await admin
      .from("study_documents")
      .select("id, user_id, title, status")
      .eq("id", documentId)
      .eq("user_id", userData.user.id)
      .maybeSingle()

    if (documentError) throw documentError
    if (!document) return jsonResponse({ error: "That document was not found in your account." }, 404)
    if (document.status !== "ready") {
      return jsonResponse({ error: "Wait until this document has finished processing." }, 409)
    }

    const { data: chunks, error: chunksError } = await admin
      .from("study_document_chunks")
      .select("chunk_index, page_number, content")
      .eq("document_id", documentId)
      .eq("user_id", userData.user.id)
      .order("chunk_index", { ascending: true })

    if (chunksError) throw chunksError
    if (!chunks?.length) {
      return jsonResponse({ error: "No processed text was found for this document. Try processing it again." }, 422)
    }

    const sourceText = chunks
      .map((chunk) => {
        const page = chunk.page_number ? ` [Page ${chunk.page_number}]` : ""
        return `${page}\n${chunk.content}`
      })
      .join("\n\n")
      .slice(0, 85000)

    if (sourceText.trim().length < 100) {
      return jsonResponse({ error: "There is not enough extracted text to generate revision materials." }, 422)
    }

    const prompt = buildPrompt(
      document.title,
      sourceText,
      resourceType,
      questionCount,
    )

    const generated = await generateWithGemini(
      prompt,
      geminiApiKey,
      geminiModel,
    )

    const validated = validateGenerated(
      generated,
      resourceType,
      questionCount,
    )

    const { data: quiz, error: quizError } = await admin
      .from("study_quizzes")
      .insert({
        user_id: userData.user.id,
        document_id: documentId,
        title: validated.title,
        quiz_type: resourceType,
      })
      .select("id")
      .single()

    if (quizError) throw quizError

    const questionRows = validated.questions.map((question, index) => ({
      quiz_id: quiz.id,
      user_id: userData.user.id,
      question_type: question.question_type,
      question: question.question,
      options: question.options,
      correct_answer: question.correct_answer,
      explanation: question.explanation || null,
      position: index,
    }))

    const { error: insertQuestionsError } = await admin
      .from("study_quiz_questions")
      .insert(questionRows)

    if (insertQuestionsError) {
      await admin.from("study_quizzes").delete().eq("id", quiz.id)
      throw insertQuestionsError
    }

    return jsonResponse({
      quizId: quiz.id,
      title: validated.title,
      questionCount: questionRows.length,
    })
  } catch (error) {
    console.error("generate-study-revision failed:", error)
    return jsonResponse(
      {
        error: error instanceof Error
          ? error.message
          : "Revision generation failed. Please try again.",
      },
      500,
    )
  }
})
