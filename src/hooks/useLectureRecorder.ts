
import { useCallback, useEffect, useRef, useState } from 'react'
import { getDeepgramAccessToken } from '../lib/deepgram'

type RecordingStatus = 'idle' | 'connecting' | 'recording' | 'stopping'

type DeepgramMessage = {
  type?: string
  channel?: {
    alternatives?: Array<{
      transcript?: string
    }>
  }
  is_final?: boolean
  description?: string
  message?: string
  err_code?: string
}

export function useLectureRecorder() {
  const [status, setStatus] = useState<RecordingStatus>('idle')
  const [transcript, setTranscript] = useState('')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)

  const socketRef = useRef<WebSocket | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const releaseMedia = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    recorderRef.current = null
  }, [])

  const closeConnection = useCallback(() => {
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current)
      stopTimerRef.current = null
    }

    const socket = socketRef.current
    socketRef.current = null

    if (socket && socket.readyState !== WebSocket.CLOSED) {
      socket.close()
    }

    releaseMedia()
    setStatus('idle')
  }, [releaseMedia])

  const startRecording = useCallback(async (keyterms: string[] = []) => {
    if (status !== 'idle') return

    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('Your browser does not support microphone recording.')
      return
    }

    setError(null)
    setTranscript('')
    setInterimTranscript('')
    setStatus('connecting')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })

      streamRef.current = stream

      const accessToken = await getDeepgramAccessToken()

      const params = new URLSearchParams({
  model: 'nova-3',
  language: 'en',
  smart_format: 'true',
  interim_results: 'true',
  punctuate: 'true',
  endpointing: '300',
})

keyterms.forEach((term) => {
  const cleanedTerm = term.trim()

  if (cleanedTerm) {
    params.append('keyterm', cleanedTerm)
  }
})

      const socket = new WebSocket(
        `wss://api.deepgram.com/v1/listen?${params.toString()}`,
        ['bearer', accessToken],
      )

      socketRef.current = socket

      socket.onopen = () => {
        if (socketRef.current !== socket) return

        console.log('[Deepgram] WebSocket connected.')

        try {
          const mimeType = MediaRecorder.isTypeSupported(
            'audio/webm;codecs=opus',
          )
            ? 'audio/webm;codecs=opus'
            : ''

          const recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream)

          recorderRef.current = recorder

          recorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
              console.log('[Audio chunk]', event.data.size, 'bytes')
            }

            if (
              event.data.size > 0 &&
              socket.readyState === WebSocket.OPEN
            ) {
              socket.send(event.data)
            }
          }

          recorder.onerror = (event) => {
            console.error('[Recorder error]', event)
            setError('Recording encountered an error.')
            closeConnection()
          }

          recorder.start(250)
          setStatus('recording')
        } catch (err) {
          console.error('[Recorder start error]', err)
          setError('Unable to start microphone recording.')
          closeConnection()
        }
      }

      socket.onmessage = (event) => {
        console.log('[Deepgram message]', event.data)

        try {
          const message = JSON.parse(event.data) as DeepgramMessage

          if (
            message.type === 'Error' ||
            message.err_code ||
            message.description
          ) {
            const reason =
              message.description ||
              message.message ||
              message.err_code ||
              'Unknown transcription error.'

            console.error('[Deepgram error]', reason)
            setError(`Transcription error: ${reason}`)
            return
          }

          if (message.type !== 'Results') return

          const text =
            message.channel?.alternatives?.[0]?.transcript?.trim()

          if (!text) return

          if (message.is_final) {
            setTranscript((previous) =>
              previous ? `${previous} ${text}` : text,
            )
            setInterimTranscript('')
          } else {
            setInterimTranscript(text)
          }
        } catch (err) {
          console.error('[Deepgram message parsing error]', err)
        }
      }

      socket.onerror = (event) => {
        console.error('[Deepgram WebSocket error]', event)
        setError('The transcription connection failed.')
      }

      socket.onclose = (event) => {
        console.log(
          '[Deepgram WebSocket closed]',
          event.code,
          event.reason,
        )

        if (socketRef.current === socket) {
          socketRef.current = null
          releaseMedia()
          setStatus('idle')

          if (event.code !== 1000 && event.code !== 1005) {
            setError(
              event.reason ||
                `Transcription connection closed unexpectedly (${event.code}).`,
            )
          }
        }
      }
    } catch (err) {
      console.error('[Recording start error]', err)

      releaseMedia()
      setStatus('idle')

      const message =
        err instanceof Error ? err.message : 'Unable to start recording.'

      setError(
        message.toLowerCase().includes('permission')
          ? 'Microphone permission was denied. Please allow microphone access.'
          : message,
      )
    }
  }, [status, closeConnection, releaseMedia])

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current
    const socket = socketRef.current

    if (!recorder || status !== 'recording') return

    setStatus('stopping')

    recorder.onstop = () => {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'CloseStream' }))

        stopTimerRef.current = setTimeout(() => {
          closeConnection()
        }, 2000)
      } else {
        closeConnection()
      }
    }

    recorder.stop()
  }, [status, closeConnection])

  useEffect(() => {
    return () => {
      if (stopTimerRef.current) {
        clearTimeout(stopTimerRef.current)
      }

      recorderRef.current?.stop()
      releaseMedia()

      if (socketRef.current) {
        socketRef.current.close()
        socketRef.current = null
      }
    }
  }, [releaseMedia])

  return {
    status,
    transcript,
    interimTranscript,
    error,
    startRecording,
    stopRecording,
  }
}
