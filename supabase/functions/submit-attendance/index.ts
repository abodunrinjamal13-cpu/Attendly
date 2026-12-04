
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

function isValidCoordinate(
  latitude: unknown,
  longitude: unknown,
): latitude is number {
  return (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  )
}

function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const earthRadius = 6371000
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180

  const latitudeDifference = toRadians(lat2 - lat1)
  const longitudeDifference = toRadians(lon2 - lon1)

  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(longitudeDifference / 2) ** 2

  const centralAngle = 2 * Math.atan2(
    Math.sqrt(a),
    Math.sqrt(1 - a),
  )

  return earthRadius * centralAngle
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
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(publicId)
    ) {
      return jsonResponse({ error: 'Invalid attendance link.' }, 400)
    }

    const { data: session, error: sessionError } = await supabase
      .from('attendance_sessions')
      .select(`
        id,
        required_fields,
        opens_at,
        closes_at,
        closing_mode,
        retention_hours,
        closed_at,
        expires_at,
        location_verification_enabled,
        classroom_latitude,
        classroom_longitude,
        location_radius_meters
      `)
      .eq('public_id', publicId)
      .maybeSingle()

    if (sessionError) {
      console.error('Session lookup failed:', sessionError.message)
      return jsonResponse({ error: 'Could not verify attendance.' }, 500)
    }

    if (!session) {
      return jsonResponse({ error: 'Attendance session not found.' }, 404)
    }

    const now = new Date()
    const opensAt = new Date(session.opens_at)
    const scheduledClose = session.closes_at
      ? new Date(session.closes_at)
      : null

    if (now < opensAt) {
      return jsonResponse(
        { error: 'Attendance has not opened yet.' },
        403,
      )
    }

    if (
      session.closed_at ||
      (scheduledClose && now >= scheduledClose)
    ) {
      return jsonResponse({ error: 'Attendance is closed.' }, 403)
    }

    if (session.expires_at && now >= new Date(session.expires_at)) {
      return jsonResponse(
        { error: 'This attendance session has expired.' },
        410,
      )
    }

    // Verify the student's location on the server.
    // Student GPS coordinates are never stored.
    if (session.location_verification_enabled) {
      const latitude = body.latitude
      const longitude = body.longitude
      const accuracy = body.accuracy

      if (
        !isValidCoordinate(latitude, longitude) ||
        typeof accuracy !== 'number' ||
        !Number.isFinite(accuracy) ||
        accuracy <= 0
      ) {
        return jsonResponse(
          {
            code: 'LOCATION_REQUIRED',
            error: 'We could not verify your location. Please allow location access and try again.',
          },
          400,
        )
      }

      if (
        !isValidCoordinate(
          session.classroom_latitude,
          session.classroom_longitude,
        ) ||
        typeof session.location_radius_meters !== 'number'
      ) {
        console.error('Session has invalid classroom location settings.')

        return jsonResponse(
          { error: 'Classroom location verification is not configured correctly.' },
          500,
        )
      }

      const distance = calculateDistanceMeters(
        latitude,
        longitude,
        session.classroom_latitude,
        session.classroom_longitude,
      )

      if (distance > session.location_radius_meters) {
        return jsonResponse(
          {
            code: 'LOCATION_OUTSIDE_RADIUS',
            error: 'You appear to be outside the permitted classroom area. Please move closer to the classroom and try again.',
          },
          403,
        )
      }
    }

    const required = session.required_fields as Record<string, boolean>

    const fullName =
      typeof body.fullName === 'string' ? body.fullName.trim() : ''

    const matricNumber =
      typeof body.matricNumber === 'string'
        ? body.matricNumber.trim()
        : ''

    const registrationNumber =
      typeof body.registrationNumber === 'string'
        ? body.registrationNumber.trim()
        : ''

    const department =
      typeof body.department === 'string'
        ? body.department.trim()
        : ''

    if (!fullName || fullName.length > 120) {
      return jsonResponse({ error: 'Please enter your full name.' }, 400)
    }

    if (required.matricNumber && !matricNumber) {
      return jsonResponse(
        { error: 'Please enter your matric number.' },
        400,
      )
    }

    if (required.registrationNumber && !registrationNumber) {
      return jsonResponse(
        { error: 'Please enter your registration number.' },
        400,
      )
    }

    if (
      matricNumber.length > 60 ||
      registrationNumber.length > 60
    ) {
      return jsonResponse(
        { error: 'Matric or registration number is too long.' },
        400,
      )
    }

    if (required.department && !department) {
      return jsonResponse(
        { error: 'Please enter your department.' },
        400,
      )
    }

    if (department.length > 120) {
      return jsonResponse(
        { error: 'Department name is too long.' },
        400,
      )
    }

    const { error: insertError } = await supabase
      .from('attendance_submissions')
      .insert({
        session_id: session.id,
        full_name: fullName,
        matric_number: matricNumber || null,
        registration_number: registrationNumber || null,
        department: department || null,
      })

    if (insertError) {
      if (insertError.code === '23505') {
        const duplicateDetails = [
          insertError.message,
          insertError.details,
          insertError.hint,
        ].join(' ')

        if (
          duplicateDetails.includes(
            'idx_attendance_unique_matric_per_session',
          )
        ) {
          return jsonResponse(
            {
              error: 'This matric number has already been used for this attendance.',
            },
            409,
          )
        }

        if (
          duplicateDetails.includes(
            'idx_attendance_unique_registration_per_session',
          )
        ) {
          return jsonResponse(
            {
              error: 'This registration number has already been used for this attendance.',
            },
            409,
          )
        }

        return jsonResponse(
          {
            error: 'This student information has already been submitted.',
          },
          409,
        )
      }

      console.error('Attendance submission failed:', insertError.message)

      return jsonResponse(
        { error: 'Could not submit attendance. Please try again.' },
        500,
      )
    }

    return jsonResponse({
      success: true,
      message: 'Your attendance has been recorded successfully.',
    })
  } catch (error) {
    console.error('Submit attendance error:', error)

    return jsonResponse(
      { error: 'Something went wrong. Please try again.' },
      500,
    )
  }
})
