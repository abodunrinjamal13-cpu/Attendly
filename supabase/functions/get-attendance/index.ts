
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('Server configuration is missing.')
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const body = await req.json()
    const publicId =
      typeof body.publicId === 'string' ? body.publicId.trim() : ''

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        publicId,
      )
    ) {
      return jsonResponse({ error: 'Invalid attendance link.' }, 400)
    }

    const { data: session, error } = await supabase
      .from('attendance_sessions')
      .select(`
        public_id,
        course_name,
        required_fields,
        opens_at,
        closes_at,
        closing_mode,
        duration_minutes,
        retention_hours,
        closed_at,
        expires_at,
        location_verification_enabled,
        location_radius_meters
      `)
      .eq('public_id', publicId)
      .maybeSingle()

    if (error) {
      console.error('Session lookup failed:', error.message)
      return jsonResponse({ error: 'Could not load attendance.' }, 500)
    }

    if (!session) {
      return jsonResponse({ error: 'Attendance session not found.' }, 404)
    }

    // The server clock is the source of truth for session availability.
    const now = new Date()
    const opensAt = new Date(session.opens_at)

    const scheduledClose = session.closes_at
      ? new Date(session.closes_at)
      : null

    const effectiveClose = session.closed_at
      ? new Date(session.closed_at)
      : scheduledClose

    let expiresAt: Date | null = session.expires_at
      ? new Date(session.expires_at)
      : null

    if (!expiresAt && effectiveClose) {
      expiresAt = new Date(
        effectiveClose.getTime() +
          session.retention_hours * 60 * 60 * 1000,
      )
    }

    if (expiresAt && now >= expiresAt) {
      return jsonResponse(
        { error: 'This attendance session has expired.' },
        410,
      )
    }

    let status: 'upcoming' | 'open' | 'closed'

    if (
      session.closed_at ||
      (scheduledClose && now >= scheduledClose)
    ) {
      status = 'closed'
    } else if (now < opensAt) {
      status = 'upcoming'
    } else {
      status = 'open'
    }

    return jsonResponse({
      success: true,
      session: {
        publicId: session.public_id,
        courseName: session.course_name,
        requiredFields: session.required_fields,
        opensAt: session.opens_at,
        closesAt: session.closes_at,
        closingMode: session.closing_mode,
        locationVerificationEnabled:
          session.location_verification_enabled,
        locationRadiusMeters: session.location_radius_meters,
        status,
      },
    })
  } catch (error) {
    console.error('Get attendance error:', error)

    return jsonResponse(
      { error: 'Something went wrong. Please try again.' },
      500,
    )
  }
})
