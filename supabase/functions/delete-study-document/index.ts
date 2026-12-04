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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405)
  }

  let admin: ReturnType<typeof createClient> | null = null
  let userId: string | null = null
  let documentId: string | null = null
  let deletionStartedAt: string | null = null
  let storageDeleted = false

  try {
    const authorization = req.headers.get("Authorization")

    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Authentication required." }, 401)
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error("Server configuration is missing.")
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: authData, error: authError } =
      await authClient.auth.getUser(authorization.slice(7))

    if (authError || !authData.user) {
      return jsonResponse({ error: "Your session is invalid." }, 401)
    }

    userId = authData.user.id

    const body = await req.json()
    documentId = body?.documentId

    if (
      typeof documentId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(documentId)
    ) {
      return jsonResponse({ error: "A valid document ID is required." }, 400)
    }

    admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: document, error: documentError } = await admin
      .from("study_documents")
      .select("id, storage_path")
      .eq("id", documentId)
      .eq("user_id", userId)
      .maybeSingle()

    if (documentError) throw new Error("DOCUMENT_LOOKUP_FAILED")

    if (!document) {
      return jsonResponse({ error: "Document not found." }, 404)
    }

    const { data: claimed, error: claimError } = await admin.rpc(
      "claim_study_document_deletion",
      {
        p_document_id: documentId,
        p_user_id: userId,
      },
    )

    if (claimError) throw new Error("DELETION_LOCK_FAILED")

    if (claimed !== true) {
      return jsonResponse({
        error: "This document is processing or another deletion is underway. Please wait and try again.",
        code: "DOCUMENT_BUSY",
      }, 409)
    }

    // Capture this request's exact lock value. Every later mutation
    // must match it, so an older request cannot affect a newer lock.
    const { data: lock, error: lockError } = await admin
      .from("study_documents")
      .select("deletion_started_at")
      .eq("id", documentId)
      .eq("user_id", userId)
      .single()

    if (lockError || !lock?.deletion_started_at) {
      throw new Error("DELETION_LOCK_VERIFICATION_FAILED")
    }

    deletionStartedAt = lock.deletion_started_at

    const { error: notesError } = await admin
      .from("study_notes")
      .update({ document_id: null })
      .eq("document_id", documentId)
      .eq("user_id", userId)

    if (notesError) throw new Error("NOTES_UNLINK_FAILED")

    const { error: quizzesError } = await admin
      .from("study_quizzes")
      .update({ document_id: null })
      .eq("document_id", documentId)
      .eq("user_id", userId)

    if (quizzesError) throw new Error("QUIZZES_UNLINK_FAILED")

    // Check whether the file still exists. This makes retries safe
    // if a previous request removed the file but failed to delete its row.
    const pathParts = document.storage_path.split("/")
    const fileName = pathParts.pop()
    const folder = pathParts.join("/")

    if (!fileName) throw new Error("INVALID_STORAGE_PATH")

    const { data: files, error: listError } = await admin.storage
      .from("study-materials")
      .list(folder, { search: fileName, limit: 100 })

    if (listError) throw new Error("STORAGE_LOOKUP_FAILED")

    const fileExists = (files ?? []).some(
      (file) => file.name === fileName,
    )

    if (fileExists) {
      const { error: storageError } = await admin.storage
        .from("study-materials")
        .remove([document.storage_path])

      if (storageError) throw new Error("STORAGE_DELETE_FAILED")
    }

    storageDeleted = true

    const { data: deletedDocument, error: deleteError } = await admin
      .from("study_documents")
      .delete()
      .eq("id", documentId)
      .eq("user_id", userId)
      .eq("deletion_started_at", deletionStartedAt)
      .select("id")
      .maybeSingle()

    if (deleteError || !deletedDocument) {
      throw new Error("DOCUMENT_RECORD_DELETE_FAILED")
    }

    return jsonResponse({ success: true, documentId })
  } catch (error) {
    console.error("Study document deletion error:", error)

    // Release only this request's lock, and only if the file
    // has not already been removed.
    if (
      admin &&
      userId &&
      documentId &&
      deletionStartedAt &&
      !storageDeleted
    ) {
      const { error: unlockError } = await admin
        .from("study_documents")
        .update({ deletion_started_at: null })
        .eq("id", documentId)
        .eq("user_id", userId)
        .eq("deletion_started_at", deletionStartedAt)

      if (unlockError) {
        console.error("Could not release deletion lock:", unlockError)
      }
    }

    return jsonResponse({
      error: storageDeleted
        ? "The file was removed, but we couldn't finish deleting its record. Please try again in 10 minutes."
        : "We couldn't delete this document. Please try again.",
    }, 500)
  }
})