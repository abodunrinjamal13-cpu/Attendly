import { createClient } from "@supabase/supabase-js"
import { extractText } from "unpdf"
import mammoth from "mammoth"
import { Buffer } from "node:buffer"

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

const MAX_PDF_PAGES = 500
const MAX_EXTRACTED_CHARACTERS = 1_000_000
const CHUNK_SIZE = 1200
const CHUNK_OVERLAP = 150

type TextPage = {
  content: string
  pageNumber: number | null
}

function createChunks(pages: TextPage[]) {
  const chunks: {
    chunk_index: number
    content: string
    page_number: number | null
    token_count: number
  }[] = []

  let totalCharacters = 0

  for (const page of pages) {
    const text = page.content.replace(/\s+/g, " ").trim()
    if (!text) continue

    totalCharacters += text.length

    if (totalCharacters > MAX_EXTRACTED_CHARACTERS) {
      throw new Error("DOCUMENT_TEXT_LIMIT")
    }

    let start = 0

    while (start < text.length) {
      const end = Math.min(start + CHUNK_SIZE, text.length)
      const content = text.slice(start, end).trim()

      if (content.length > 0) {
        chunks.push({
          chunk_index: chunks.length,
          content,
          page_number: page.pageNumber,
          token_count: Math.ceil(content.length / 4),
        })
      }

      if (end >= text.length) break
      start = end - CHUNK_OVERLAP
    }
  }

  return chunks
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405)
  }

  let documentId: string | null = null
  let userId: string | null = null
  let admin: any = null
  let processingClaimed = false

  try {
    const authorization = req.headers.get("Authorization")

    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Authentication required." }, 401)
    }

    const token = authorization.slice(7)

    const supabaseUrl = Deno.env.get("SUPABASE_URL")
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error("SERVER_CONFIGURATION_MISSING")
    }

    // Verify the actual user token.
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token)

    if (authError || !authData.user) {
      return jsonResponse({
        error: "Your session is invalid. Please refresh and try again.",
      }, 401)
    }

    userId = authData.user.id

    // Require a registered account for Premium document processing.
    if (authData.user.is_anonymous || !authData.user.email) {
      return jsonResponse({
        error: "Create an account to access Lecture Notes Premium.",
        code: "PREMIUM_REQUIRED",
      }, 403)
    }

    // Verify Premium entitlement directly from the database.
    const entitlementAdmin: any = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const { data: subscription, error: subscriptionError } =
      await entitlementAdmin
        .from("user_subscriptions")
        .select("status, trial_ends_at, current_period_end")
        .eq("user_id", userId)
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
      subscription.status === "trialing" &&
      !!subscription.trial_ends_at &&
      Number.isFinite(Date.parse(subscription.trial_ends_at)) &&
      Date.parse(subscription.trial_ends_at) > now

    const paidAccess =
      subscription !== null &&
      ["active", "cancelled", "past_due"].includes(subscription.status) &&
      !!subscription.current_period_end &&
      Number.isFinite(Date.parse(subscription.current_period_end)) &&
      Date.parse(subscription.current_period_end) > now

    if (!trialAccess && !paidAccess) {
      return jsonResponse({
        error: "Your Premium access is inactive or has expired. Start your free trial or choose a Premium plan to continue.",
        code: "PREMIUM_REQUIRED",
      }, 403)
    }

    const body = await req.json()
    documentId = body?.documentId

    if (
      typeof documentId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(documentId)
    ) {
      return jsonResponse({
        error: "A valid document ID is required.",
      }, 400)
    }

    admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    // Confirm that the document belongs to the authenticated user.
    const { data: document, error: documentError } = await admin
      .from("study_documents")
      .select("id, user_id, storage_path, mime_type, original_file_name")
      .eq("id", documentId)
      .eq("user_id", userId)
      .single()

    if (documentError || !document) {
      return jsonResponse({ error: "Document not found." }, 404)
    }

    // Atomically claim the document.
    // Only one request can process it at a time.
    const { data: claimed, error: claimError } = await admin.rpc(
      "claim_study_document_processing",
      {
        p_document_id: documentId,
        p_user_id: userId,
      },
    )

    if (claimError) {
      console.error("Processing claim failed:", claimError)
      throw new Error("PROCESSING_CLAIM_FAILED")
    }

    if (claimed !== true) {
      return jsonResponse({
        error: "This document is already being processed. Please wait.",
        code: "ALREADY_PROCESSING",
      }, 409)
    }

    processingClaimed = true

    // Download the private original file.
    const { data: file, error: downloadError } = await admin.storage
      .from("study-materials")
      .download(document.storage_path)

    if (downloadError || !file) {
      throw new Error("FILE_DOWNLOAD_FAILED")
    }

    const bytes = new Uint8Array(await file.arrayBuffer())

    let pages: TextPage[] = []
    let pageCount: number | null = null

    if (document.mime_type === "application/pdf") {
      const result = await extractText(bytes)

      if (result.totalPages > MAX_PDF_PAGES) {
        throw new Error("PDF_PAGE_LIMIT")
      }

      pageCount = result.totalPages

      const extractedPages = Array.isArray(result.text)
        ? result.text
        : [result.text]

      pages = extractedPages.map((content, index) => ({
        content: String(content ?? ""),
        pageNumber: index + 1,
      }))
    } else if (
      document.mime_type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      const result = await mammoth.extractRawText({
        buffer: Buffer.from(bytes),
      })

      pages = [{
        content: result.value ?? "",
        pageNumber: null,
      }]
    } else {
      throw new Error("UNSUPPORTED_FILE_TYPE")
    }

    const chunks = createChunks(pages)

    if (chunks.length === 0) {
      throw new Error("NO_EXTRACTABLE_TEXT")
    }

    // Atomically replace old chunks.
    // If insertion fails, PostgreSQL rolls back the deletion too.
    const { data: insertedCount, error: replaceError } = await admin.rpc(
      "replace_study_document_chunks",
      {
        p_document_id: documentId,
        p_user_id: userId,
        p_chunks: chunks,
      },
    )

    if (replaceError) {
      console.error("Chunk replacement failed:", replaceError)
      throw new Error("CHUNK_REPLACEMENT_FAILED")
    }

    // Mark the document ready and release its processing lock.
    const { data: updatedDocument, error: updateError } = await admin
      .from("study_documents")
      .update({
        status: "ready",
        page_count: pageCount,
        processing_started_at: null,
      })
      .eq("id", documentId)
      .eq("user_id", userId)
      .eq("status", "processing")
      .select("id")
      .maybeSingle()

    if (updateError || !updatedDocument) {
      throw new Error("DOCUMENT_UPDATE_FAILED")
    }

    processingClaimed = false

    return jsonResponse({
      success: true,
      documentId,
      pageCount,
      chunkCount: insertedCount,
    })
  } catch (error) {
    console.error("Study document processing error:", error)

    // Only release a lock actually claimed by this request.
    // Never delete existing chunks on failure.
    if (admin && documentId && userId && processingClaimed) {
      const { error: releaseError } = await admin
        .from("study_documents")
        .update({
          status: "failed",
          processing_started_at: null,
        })
        .eq("id", documentId)
        .eq("user_id", userId)
        .eq("status", "processing")

      if (releaseError) {
        console.error("Could not release processing lock:", releaseError)
      }
    }

    const message = error instanceof Error ? error.message : ""

    if (message === "NO_EXTRACTABLE_TEXT") {
      return jsonResponse({
        error: "We couldn't find readable text in this file. Scanned PDFs are not supported yet.",
      }, 422)
    }

    if (message === "PDF_PAGE_LIMIT") {
      return jsonResponse({
        error: `This PDF exceeds the ${MAX_PDF_PAGES}-page limit.`,
      }, 422)
    }

    if (message === "DOCUMENT_TEXT_LIMIT") {
      return jsonResponse({
        error: "This document contains too much text to process.",
      }, 422)
    }

    if (message === "UNSUPPORTED_FILE_TYPE") {
      return jsonResponse({
        error: "This file type is not supported.",
      }, 415)
    }

    return jsonResponse({
      error: "We couldn't process this document. Your uploaded file is still saved; please try again.",
    }, 500)
  }
})
