
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const respond = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

async function hashToken(token: string) {
  const bytes = new TextEncoder().encode(token)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return respond({ error: 'Method not allowed.' }, 405)
  }

  try {
    const url = Deno.env.get('SUPABASE_URL')
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!url || !key) {
      throw new Error('Server configuration is missing.')
    }

    const supabase = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const body = await req.json()
    const token = typeof body.token === 'string' ? body.token.trim() : ''
    const action = body.action

    if (!token || token.length > 200) {
      return respond({ error: 'Invalid management link.' }, 400)
    }

    if (!['get', 'close'].includes(action)) {
      return respond({ error: 'Invalid action.' }, 400)
    }

    const tokenHash = await hashToken(token)

    const { data: session, error: sessionError } = await supabase
      .from('attendance_sessions')
      .select('*')
      .eq('management_token_hash', tokenHash)
      .maybeSingle()

    if (sessionError) {
      console.error(sessionError.message)
      return respond({ error: 'Could not load attendance.' }, 500)
    }

    if (!session) {
      return respond({ error: 'Invalid management link.' }, 404)
    }

    const now = new Date()
    const scheduledClose = session.closes_at
      ? new Date(session.closes_at)
      : null

    const isClosed =
      Boolean(session.closed_at) ||
      Boolean(scheduledClose && now >= scheduledClose)

    if (action === 'close') {
      if (isClosed) {
        return respond({ error: 'Attendance is already closed.' }, 400)
      }

      const closedAt = now.toISOString()
      const expiresAt = new Date(
        now.getTime() + session.retention_hours * 60 * 60 * 1000,
      ).toISOString()

      const { error } = await supabase
        .from('attendance_sessions')
        .update({
          closed_at: closedAt,
          expires_at: expiresAt,
        })
        .eq('id', session.id)

      if (error) {
        console.error(error.message)
        return respond({ error: 'Could not close attendance.' }, 500)
      }

      return respond({
        success: true,
        message: 'Attendance closed successfully.',
      })
    }

    const { data: submissions, error: submissionsError } = await supabase
      .from('attendance_submissions')
      .select('id, full_name, matric_number, registration_number, department, submitted_at')
      .eq('session_id', session.id)
      .order('full_name', { ascending: true })

    if (submissionsError) {
      console.error(submissionsError.message)
      return respond({ error: 'Could not load student records.' }, 500)
    }

    return respond({
      success: true,
      session: {
        courseName: session.course_name,
        status: isClosed ? 'closed' : now < new Date(session.opens_at) ? 'upcoming' : 'open',
        retentionHours: session.retention_hours,
        closesAt: session.closes_at,
        closedAt: session.closed_at,
      },
      submissions: submissions ?? [],
    })
  } catch (error) {
    console.error('Management error:', error)
    return respond({ error: 'Something went wrong. Please try again.' }, 500)
  }
})
