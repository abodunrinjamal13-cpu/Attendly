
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

function generateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

async function hashToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token)
  const hash = await crypto.subtle.digest('SHA-256', data)

  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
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
      throw new Error('Supabase server configuration is missing.')
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const body = await req.json()

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ error: 'Invalid request.' }, 400)
    }

    const courseName =
      typeof body.courseName === 'string' ? body.courseName.trim() : ''

    const requiredFields = body.requiredFields
    const closingMode = body.closingMode
    const retentionHours = Number(body.retentionHours)

    const locationVerificationEnabled =
      body.locationVerificationEnabled === true

    let classroomLatitude: number | null = null
    let classroomLongitude: number | null = null
    let locationRadiusMeters: number | null = null

    if (locationVerificationEnabled) {
      classroomLatitude = body.classroomLatitude
      classroomLongitude = body.classroomLongitude
      locationRadiusMeters = body.locationRadiusMeters

      if (
        typeof classroomLatitude !== 'number' ||
        !Number.isFinite(classroomLatitude) ||
        classroomLatitude < -90 ||
        classroomLatitude > 90 ||
        typeof classroomLongitude !== 'number' ||
        !Number.isFinite(classroomLongitude) ||
        classroomLongitude < -180 ||
        classroomLongitude > 180
      ) {
        return jsonResponse(
          { error: 'Capture a valid classroom location.' },
          400,
        )
      }

      if (
        typeof locationRadiusMeters !== 'number' ||
        ![50, 100, 200, 500].includes(locationRadiusMeters)
      ) {
        return jsonResponse(
          { error: 'Choose a valid location radius.' },
          400,
        )
      }
    }

    if (!courseName || courseName.length > 120) {
      return jsonResponse({ error: 'Enter a valid course name.' }, 400)
    }

    if (
      !requiredFields ||
      typeof requiredFields !== 'object' ||
      requiredFields.fullName !== true ||
      typeof requiredFields.matricNumber !== 'boolean' ||
      typeof requiredFields.registrationNumber !== 'boolean' ||
      typeof requiredFields.department !== 'boolean'
    ) {
      return jsonResponse({ error: 'Invalid attendance fields.' }, 400)
    }

    const opensAt = new Date(body.opensAt)
    const now = new Date()

    if (Number.isNaN(opensAt.getTime())) {
      return jsonResponse({ error: 'Enter a valid opening time.' }, 400)
    }

    if (opensAt <= now) {
      return jsonResponse(
        { error: 'The attendance opening time must be in the future.' },
        400,
      )
    }

    if (![24, 48].includes(retentionHours)) {
      return jsonResponse({ error: 'Invalid data retention period.' }, 400)
    }

    if (!['duration', 'manual'].includes(closingMode)) {
      return jsonResponse({ error: 'Choose a valid closing option.' }, 400)
    }

    let closesAt: Date | null = null
    let expiresAt: Date | null = null
    let durationMinutes: number | null = null

    if (closingMode === 'duration') {
      durationMinutes = Number(body.durationMinutes)

      if (
        !Number.isInteger(durationMinutes) ||
        durationMinutes < 1 ||
        durationMinutes > 10080
      ) {
        return jsonResponse(
          { error: 'Choose a valid attendance duration.' },
          400,
        )
      }

      closesAt = new Date(
        opensAt.getTime() + durationMinutes * 60 * 1000,
      )

      expiresAt = new Date(
        closesAt.getTime() + retentionHours * 60 * 60 * 1000,
      )
    }

    const managementToken = generateToken()
    const managementTokenHash = await hashToken(managementToken)
    const publicId = crypto.randomUUID()

    const { data, error } = await supabase
      .from('attendance_sessions')
      .insert({
        public_id: publicId,
        management_token_hash: managementTokenHash,
        course_name: courseName,
        required_fields: requiredFields,
        opens_at: opensAt.toISOString(),
        closes_at: closesAt?.toISOString() ?? null,
        expires_at: expiresAt?.toISOString() ?? null,
        closing_mode: closingMode,
        duration_minutes: durationMinutes,
        retention_hours: retentionHours,
        location_verification_enabled: locationVerificationEnabled,
        classroom_latitude: classroomLatitude,
        classroom_longitude: classroomLongitude,
        location_radius_meters: locationRadiusMeters,
      })
      .select(`
        id,
        public_id,
        course_name,
        opens_at,
        closes_at,
        closing_mode,
        duration_minutes,
        retention_hours,
        location_verification_enabled,
        location_radius_meters
      `)
      .single()

    if (error) {
      console.error('Attendance creation failed:', error.message)
      return jsonResponse(
        { error: 'Could not create attendance session.' },
        500,
      )
    }

    return jsonResponse({
      success: true,
      session: data,
      managementToken,
    })
  } catch (error) {
    console.error('Create attendance error:', error)

    return jsonResponse(
      { error: 'Something went wrong. Please try again.' },
      500,
    )
  }
})
