
import { supabase } from './supabase'

type DeepgramTokenResponse = {
  access_token: string
  expires_in: number
}

export async function getDeepgramAccessToken(): Promise<string> {
  const { data, error } =
    await supabase.functions.invoke<DeepgramTokenResponse>(
      'deepgram-token',
      { body: {} },
    )

  if (error) {
    throw new Error(
      error.message || 'Unable to connect to transcription service.',
    )
  }

  if (!data?.access_token) {
    throw new Error('Deepgram did not return an access token.')
  }

  return data.access_token
}
