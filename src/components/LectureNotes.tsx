
import { supabase } from '../lib/supabase'
import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Mic,
  NotebookPen,
  GraduationCap,
  History,
  Square,
  LoaderCircle,
  AlertCircle,
  Sun,
  Check,
  Sparkles,
  X,
  Download,
} from 'lucide-react'
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx'
import { useLectureRecorder } from '../hooks/useLectureRecorder'

type LectureNotesProps = {
  onExportToStudyMate: () => void
}

type ScreenWakeLock = {
  release: () => Promise<void>
  addEventListener: (type: 'release', listener: () => void) => void
}

type WakeLockNavigator = Navigator & {
  wakeLock?: {
    request: (type: 'screen') => Promise<ScreenWakeLock>
  }
}

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-2'

const highlights = [
  {
    title: 'Live transcript',
    description: 'Follow the lecture as it is captured.',
    icon: AudioLines,
  },
  {
    title: 'Organised notes',
    description: 'Keep lecture content together in one place.',
    icon: NotebookPen,
  },
  {
    title: 'Use in StudyMate',
    description: 'Turn your notes into revision material.',
    icon: GraduationCap,
  },
]

async function createLectureDocx(
  courseName: string,
  lectureTopic: string,
  noteText: string,
): Promise<Blob> {
  const title =
    lectureTopic.trim() || courseName.trim() || 'Untitled lecture'

  const paragraphs = noteText
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        new Paragraph({
          children: [new TextRun(paragraph)],
          spacing: { after: 200, line: 360 },
        }),
    )

  const document = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            text: title,
            heading: HeadingLevel.TITLE,
            spacing: { after: 200 },
          }),
          ...(courseName.trim()
            ? [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Course: ${courseName.trim()}`,
                      bold: true,
                    }),
                  ],
                  spacing: { after: 200 },
                }),
              ]
            : []),
          new Paragraph({
            children: [
              new TextRun({
                text: `Date: ${new Date().toLocaleDateString()}`,
                color: '777777',
              }),
            ],
            spacing: { after: 400 },
          }),
          ...paragraphs,
        ],
      },
    ],
  })

  return Packer.toBlob(document)
}

function getSafeFileName(value: string): string {
  return (
    value
      .trim()
      .replace(/[<>:"/\\|?*]+/g, '_')
      .replace(/\s+/g, ' ')
      .slice(0, 100) || 'Lecture notes'
  )
}

function getFileTitle(fileName: string): string {
  return fileName.replace(/\.docx$/i, '').trim() || 'Lecture notes'
}

function LectureNotes({
  onExportToStudyMate,
}: LectureNotesProps) {
  const {
    status,
    transcript,
    interimTranscript,
    error,
    startRecording,
    stopRecording,
  } = useLectureRecorder()

  const [sessionOpen, setSessionOpen] = useState(false)
  const [noteText, setNoteText] = useState('')
  const [courseName, setCourseName] = useState('')
  const [lectureTopic, setLectureTopic] = useState('')
  const [isPreparingVocabulary, setIsPreparingVocabulary] = useState(false)
  const [keepScreenAwake, setKeepScreenAwake] = useState(false)
  const [wakeLockError, setWakeLockError] = useState<string | null>(null)

  const [isReviewing, setIsReviewing] = useState(false)
  const [reviewDraft, setReviewDraft] = useState<string | null>(null)
  const [reviewError, setReviewError] = useState<string | null>(null)

  const [isDownloading, setIsDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportedDocumentId, setExportedDocumentId] = useState<string | null>(
    null,
  )

  const previousTranscriptRef = useRef('')
  const wakeLockRef = useRef<ScreenWakeLock | null>(null)

  const isRecording = status === 'recording'
  const isConnecting = status === 'connecting'
  const isStopping = status === 'stopping'

  const isPreparing = isPreparingVocabulary || isConnecting

  // Append only newly recognised final words to the editable note.
  useEffect(() => {
    if (!transcript) {
      previousTranscriptRef.current = ''
      return
    }

    const previous = previousTranscriptRef.current
    const addition = transcript.startsWith(previous)
      ? transcript.slice(previous.length).trim()
      : transcript

    if (addition) {
      setNoteText((current) =>
        current ? `${current} ${addition}` : addition,
      )
    }

    previousTranscriptRef.current = transcript
  }, [transcript])

  // Release the screen wake lock when recording stops.
  useEffect(() => {
    if (!isRecording) {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release()
        wakeLockRef.current = null
      }

      setKeepScreenAwake(false)
    }
  }, [isRecording])

  // Reacquire the wake lock when the user returns to the page.
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (
        document.visibilityState !== 'visible' ||
        !keepScreenAwake ||
        wakeLockRef.current
      ) {
        return
      }

      const wakeLockApi = (navigator as WakeLockNavigator).wakeLock

      if (!wakeLockApi) return

      try {
        const lock = await wakeLockApi.request('screen')
        wakeLockRef.current = lock

        lock.addEventListener('release', () => {
          if (wakeLockRef.current === lock) {
            wakeLockRef.current = null
          }
        })
      } catch (err) {
        console.warn('[Screen wake lock error]', err)
        setWakeLockError('Unable to keep the screen awake.')
        setKeepScreenAwake(false)
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange,
      )
    }
  }, [keepScreenAwake])

  const handleToggleScreenAwake = async () => {
    if (keepScreenAwake) {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release()
        wakeLockRef.current = null
      }

      setKeepScreenAwake(false)
      setWakeLockError(null)
      return
    }

    const wakeLockApi = (navigator as WakeLockNavigator).wakeLock

    if (!wakeLockApi) {
      setWakeLockError(
        'Your browser does not support keeping the screen awake.',
      )
      return
    }

    try {
      const lock = await wakeLockApi.request('screen')
      wakeLockRef.current = lock

      lock.addEventListener('release', () => {
        if (wakeLockRef.current === lock) {
          wakeLockRef.current = null
        }
      })

      setKeepScreenAwake(true)
      setWakeLockError(null)
    } catch (err) {
      console.warn('[Screen wake lock error]', err)
      setWakeLockError('Unable to keep the screen awake.')
    }
  }

  const handleStart = async () => {
    previousTranscriptRef.current = ''
    setNoteText('')
    setReviewDraft(null)
    setReviewError(null)
    setDownloadError(null)
    setExportError(null)
    setExportedDocumentId(null)
    setSessionOpen(true)
    setIsPreparingVocabulary(true)

    let keyterms: string[] = []

    if (courseName.trim() || lectureTopic.trim()) {
      try {
        const { data, error } = await supabase.functions.invoke<{
          keyterms: string[]
        }>('generate-lecture-keyterms', {
          body: {
            courseName: courseName.trim(),
            lectureTopic: lectureTopic.trim(),
          },
        })

        if (error) throw error

        keyterms = Array.isArray(data?.keyterms) ? data.keyterms : []
      } catch (err) {
        console.warn('[Lecture keyterms generation failed]', err)
      }
    }

    setIsPreparingVocabulary(false)
    await startRecording(keyterms)
  }

  // Ask AI to correct the transcript without changing the original notes.
  const handleReview = async () => {
    if (!noteText.trim() || isReviewing) return

    setIsReviewing(true)
    setReviewError(null)
    setReviewDraft(null)

    try {
      const { data, error } = await supabase.functions.invoke<{
        correctedText: string
      }>('review-lecture-notes', {
        body: {
          transcript: noteText.trim(),
        },
      })

      if (error) throw error

      if (
        typeof data?.correctedText !== 'string' ||
        !data.correctedText.trim()
      ) {
        throw new Error('The AI did not return corrected notes.')
      }

      setReviewDraft(data.correctedText.trim())
    } catch (err) {
      console.error('[Lecture note review failed]', err)

      setReviewError(
        err instanceof Error
          ? err.message
          : 'Unable to review your lecture notes. Please try again.',
      )
    } finally {
      setIsReviewing(false)
    }
  }

  // Generate and download the currently accepted notes as a Word document.
  const handleDownloadDocx = async () => {
    if (!noteText.trim() || isDownloading) return

    setIsDownloading(true)
    setDownloadError(null)

    try {
      const blob = await createLectureDocx(
        courseName,
        lectureTopic,
        noteText.trim(),
      )

      const safeTitle = getSafeFileName(
        lectureTopic.trim() || courseName.trim() || 'Lecture notes',
      )

      const file = new File([blob], `${safeTitle}.docx`, {
        type: DOCX_MIME,
      })

      const url = URL.createObjectURL(file)
      const link = document.createElement('a')

      link.href = url
      link.download = file.name
      document.body.appendChild(link)
      link.click()
      link.remove()

      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      console.error('[DOCX download failed]', err)

      setDownloadError(
        err instanceof Error
          ? err.message
          : 'Unable to download your lecture notes. Please try again.',
      )
    } finally {
      setIsDownloading(false)
    }
  }

  // Upload the accepted lecture notes into the student's StudyMate library.
  const handleExportToStudyMate = async () => {
    if (!noteText.trim() || isExporting) return

    setIsExporting(true)
    setExportError(null)

    try {
      let documentId = exportedDocumentId

      // If the document has already been uploaded, only retry processing.
      if (!documentId) {
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser()

        if (userError) throw userError

        if (!user) {
          throw new Error(
            'Your session has expired. Please refresh and try again.',
          )
        }

        const blob = await createLectureDocx(
          courseName,
          lectureTopic,
          noteText.trim(),
        )

        const safeTitle = getSafeFileName(
          lectureTopic.trim() || courseName.trim() || 'Lecture notes',
        )

        const fileName = `${safeTitle}.docx`
        const file = new File([blob], fileName, {
          type: DOCX_MIME,
        })

        const newDocumentId = crypto.randomUUID()
        const safeStorageName = fileName.replace(/[^\w.-]+/g, '_')
        const storagePath = `${user.id}/${newDocumentId}/${safeStorageName}`

        const { error: uploadError } = await supabase.storage
          .from('study-materials')
          .upload(storagePath, file, {
            contentType: DOCX_MIME,
            upsert: false,
          })

        if (uploadError) throw uploadError

        const { error: insertError } = await supabase
          .from('study_documents')
          .insert({
            id: newDocumentId,
            user_id: user.id,
            title: getFileTitle(fileName),
            original_file_name: fileName,
            storage_path: storagePath,
            mime_type: DOCX_MIME,
            file_size_bytes: file.size,
            status: 'uploaded',
          })

        if (insertError) {
          // Remove the uploaded file if its database record could not be created.
          const { error: cleanupError } = await supabase.storage
            .from('study-materials')
            .remove([storagePath])

          if (cleanupError) {
            console.error(
              '[StudyMate export cleanup failed]',
              cleanupError,
            )
          }

          throw insertError
        }

        documentId = newDocumentId
        setExportedDocumentId(newDocumentId)
      }

      // Process the uploaded document using StudyMate's existing pipeline.
      const { error: processingError } =
        await supabase.functions.invoke('process-study-document', {
          body: { documentId },
        })

      if (processingError) {
        throw new Error(
          `Your notes have been uploaded to StudyMate, but processing could not start. You can retry without uploading the document again. ${processingError.message}`,
        )
      }

      // Navigate only after the document has been uploaded and processing invoked.
      onExportToStudyMate()
    } catch (err) {
      console.error('[StudyMate lecture export failed]', err)

      setExportError(
        err instanceof Error
          ? err.message
          : 'Unable to export your lecture notes to StudyMate. Please try again.',
      )
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div className="min-h-full bg-[#F7F8FA]">
{!sessionOpen ? (
        <main className="mx-auto w-full max-w-4xl px-5 pb-16 pt-8 sm:px-8 sm:pt-10">
          <section className="rounded-2xl border border-[#E3E7EE] bg-white p-6 sm:p-8">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#EEF3FD] text-[#2563EB]">
              <Mic size={22} />
            </div>

            <h2 className="mt-5 text-xl font-semibold tracking-tight text-[#1A2233]">
              Record a lecture
            </h2>

            <p className="mt-2 max-w-lg text-sm leading-6 text-[#6B7486]">
              Add your course and lecture topic to improve transcription
              accuracy. Your lecture will be transcribed directly into a
              note page.
            </p>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="course-name"
                  className="mb-2 block text-xs font-semibold text-[#344054]"
                >
                  Course name
                  <span className="ml-1 font-normal text-[#929AAA]">
                    (optional)
                  </span>
                </label>

                <input
                  id="course-name"
                  type="text"
                  value={courseName}
                  onChange={(event) => setCourseName(event.target.value)}
                  placeholder="e.g. Introduction to Biology"
                  className="h-11 w-full rounded-lg border border-[#E3E7EE] bg-white px-3 text-sm text-[#344054] outline-none placeholder:text-[#A0A8B5] focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10"
                />
              </div>

              <div>
                <label
                  htmlFor="lecture-topic"
                  className="mb-2 block text-xs font-semibold text-[#344054]"
                >
                  Lecture topic
                  <span className="ml-1 font-normal text-[#929AAA]">
                    (optional)
                  </span>
                </label>

                <input
                  id="lecture-topic"
                  type="text"
                  value={lectureTopic}
                  onChange={(event) => setLectureTopic(event.target.value)}
                  placeholder="e.g. Cell Structure"
                  className="h-11 w-full rounded-lg border border-[#E3E7EE] bg-white px-3 text-sm text-[#344054] outline-none placeholder:text-[#A0A8B5] focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleStart}
              disabled={
                isPreparingVocabulary ||
                isConnecting ||
                isRecording ||
                isStopping
              }
              className={`mt-7 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-52 ${focusRing}`}
            >
              {isPreparingVocabulary || isConnecting ? (
                <LoaderCircle size={18} className="animate-spin" />
              ) : (
                <Mic size={18} />
              )}

              {isPreparingVocabulary
                ? 'Preparing lecture...'
                : isConnecting
                  ? 'Connecting...'
                  : 'Start recording'}
            </button>

            {error && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2 rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700"
              >
                <AlertCircle size={17} className="mt-0.5 shrink-0" />
                {error}
              </div>
            )}

            <div className="mt-8 grid gap-5 border-t border-[#EEF0F4] pt-6 sm:grid-cols-3">
              {highlights.map(({ title, description, icon: Icon }) => (
                <div key={title} className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F3F5F8] text-[#657187]">
                    <Icon size={18} />
                  </div>

                  <div>
                    <h3 className="text-[13px] font-semibold text-[#1A2233]">
                      {title}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-[#6B7486]">
                      {description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-8">
            <div className="flex items-center gap-2">
              <History size={18} className="text-[#7B8494]" />
              <h2 className="text-base font-semibold text-[#1A2233]">
                Your lecture sessions
              </h2>
            </div>

            <div className="mt-4 rounded-xl border border-[#E3E7EE] bg-white px-6 py-10 text-center">
              <NotebookPen size={24} className="mx-auto text-[#7B8494]" />
              <h3 className="mt-3 text-sm font-semibold text-[#1A2233]">
                No saved sessions yet
              </h3>
              <p className="mt-1 text-xs text-[#6B7486]">
                Completed lecture sessions will appear here once saving is
                implemented.
              </p>
            </div>
          </section>
        </main>
      ) : (
        <main className="mx-auto w-full max-w-4xl px-4 pb-32 pt-5 sm:px-8 sm:pt-8">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[#8A93A3]">
                Lecture document
              </p>
              <h2 className="mt-1 text-lg font-semibold text-[#1A2233]">
                {lectureTopic.trim() || courseName.trim() || 'Untitled lecture'}
              </h2>
              {courseName.trim() && lectureTopic.trim() && (
                <p className="mt-1 text-xs text-[#8A93A3]">
                  {courseName.trim()}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[#8A93A3]">
              <NotebookPen size={15} />
              Live notes
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700"
            >
              <AlertCircle size={17} className="mt-0.5 shrink-0" />
              <p>{error}</p>
            </div>
          )}

          <section className="overflow-hidden rounded-xl border border-[#E3E7EE] bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF0F4] px-5 py-4 sm:px-8">
              <span className="text-xs font-medium text-[#6B7486]">
                Your notes
              </span>

              <div className="flex flex-wrap items-center gap-3">
                {isRecording && (
                  <button
                    type="button"
                    onClick={handleToggleScreenAwake}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition-colors ${
                      keepScreenAwake
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-[#F3F5F8] text-[#657187] hover:bg-[#E9EDF3]'
                    } ${focusRing}`}
                  >
                    <Sun size={14} />
                    {keepScreenAwake ? 'Screen stays on' : 'Keep screen on'}
                  </button>
                )}

                <span
                  className={`text-[11px] ${
                    isRecording
                      ? 'text-red-500'
                      : isPreparing
                        ? 'text-emerald-600'
                        : 'text-[#929AAA]'
                  }`}
                >
                  {isRecording
                    ? 'Transcribing...'
                    : isPreparing
                      ? 'Connecting...'
                      : isStopping
                        ? 'Finishing...'
                        : 'Recording stopped'}
                </span>
              </div>
            </div>

            {wakeLockError && (
              <div className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs text-amber-700">
                {wakeLockError}
              </div>
            )}

            <div className="p-5 sm:p-8">
              <textarea
                value={noteText}
                onChange={(event) => setNoteText(event.target.value)}
                placeholder={
                  isConnecting
                    ? 'Connecting to the transcription service...'
                    : 'Your lecture transcript will appear here as you speak. You can also type or edit your notes.'
                }
                aria-label="Lecture notes"
                className="min-h-[65vh] w-full resize-y overflow-y-auto border-0 bg-transparent text-[15px] leading-8 text-[#344054] outline-none placeholder:text-[#A0A8B5] focus:ring-0"
              />

              {interimTranscript && (
                <div className="mt-3 border-t border-dashed border-[#E3E7EE] pt-3">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#929AAA]">
                    Recognising speech
                  </p>
                  <p className="text-sm leading-7 text-[#8A93A3]">
                    {interimTranscript}
                  </p>
                </div>
              )}

              {!noteText && !interimTranscript && (
                <div className="border-t border-dashed border-[#EEF0F4] pt-4">
                  <div className="flex items-center gap-2 text-xs text-[#929AAA]">
                    <AudioLines size={16} />
                    {isConnecting
                      ? 'Preparing your note page...'
                      : 'Waiting for speech...'}
                  </div>
                </div>
              )}
            </div>
          </section>

          {sessionOpen && status === 'idle' && noteText.trim() && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleReview}
                disabled={isReviewing || isExporting}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`}
              >
                {isReviewing ? (
                  <LoaderCircle size={17} className="animate-spin" />
                ) : (
                  <Sparkles size={17} />
                )}
                {isReviewing ? 'Reviewing your notes...' : 'Review with AI'}
              </button>

              <button
                type="button"
                onClick={handleDownloadDocx}
                disabled={isDownloading || isExporting}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-[#E3E7EE] bg-white px-5 text-sm font-semibold text-[#344054] transition-colors hover:bg-[#F3F5F8] disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`}
              >
                {isDownloading ? (
                  <LoaderCircle size={17} className="animate-spin" />
                ) : (
                  <Download size={17} />
                )}
                {isDownloading ? 'Preparing document...' : 'Download as DOCX'}
              </button>

              <button
                type="button"
                onClick={handleExportToStudyMate}
                disabled={isExporting || isReviewing || isDownloading}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#172F59] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#102344] disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`}
              >
                {isExporting ? (
                  <LoaderCircle size={17} className="animate-spin" />
                ) : (
                  <GraduationCap size={18} />
                )}
                {isExporting
                  ? 'Sending to StudyMate...'
                  : exportedDocumentId
                    ? 'Retry StudyMate processing'
                    : 'Export to StudyMate'}
              </button>
            </div>
          )}

          {reviewError && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700"
            >
              {reviewError}
            </div>
          )}

          {downloadError && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700"
            >
              {downloadError}
            </div>
          )}

          {exportError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-lg border border-amber-100 bg-amber-50 p-3 text-sm text-amber-800"
            >
              <AlertCircle size={17} className="mt-0.5 shrink-0" />
              <p>{exportError}</p>
            </div>
          )}

          {reviewDraft !== null && (
            <section className="mt-6 overflow-hidden rounded-xl border border-[#C9D9FA] bg-white shadow-sm">
              <div className="flex items-center gap-2 border-b border-[#EEF0F4] bg-[#F5F8FF] px-5 py-4">
                <Sparkles size={17} className="text-[#2563EB]" />
                <div>
                  <h3 className="text-sm font-semibold text-[#1A2233]">
                    AI-corrected lecture notes
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6B7486]">
                    Review and edit these corrections before accepting them.
                  </p>
                </div>
              </div>

              <div className="p-5 sm:p-8">
                <textarea
                  value={reviewDraft}
                  onChange={(event) => setReviewDraft(event.target.value)}
                  aria-label="AI-corrected lecture notes"
                  className="min-h-[50vh] w-full resize-y border-0 bg-transparent text-[15px] leading-8 text-[#344054] outline-none focus:ring-0"
                />

                <div className="mt-5 flex flex-wrap gap-3 border-t border-[#EEF0F4] pt-5">
                  <button
                    type="button"
                    onClick={() => {
                      setNoteText(reviewDraft)
                      setReviewDraft(null)
                      setReviewError(null)
                      setExportedDocumentId(null)
                      setExportError(null)
                    }}
                    className={`inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white hover:bg-[#1D4ED8] ${focusRing}`}
                  >
                    <Check size={16} />
                    Accept corrections
                  </button>

                  <button
                    type="button"
                    onClick={() => setReviewDraft(null)}
                    className={`inline-flex h-10 items-center gap-2 rounded-lg border border-[#E3E7EE] px-4 text-sm font-semibold text-[#526075] hover:bg-[#F7F8FA] ${focusRing}`}
                  >
                    <X size={16} />
                    Discard
                  </button>
                </div>
              </div>
            </section>
          )}

          <p className="mt-3 text-center text-[11px] leading-5 text-[#929AAA]">
            Your notes remain on this page when you stop recording. Review
            them with AI before downloading or using them for revision.
          </p>
        </main>
      )}

      {sessionOpen && isRecording && (
        <div className="pointer-events-none fixed bottom-5 right-5 z-50 sm:bottom-8 sm:right-8">
          <button
            type="button"
            onClick={stopRecording}
            className={`pointer-events-auto inline-flex h-12 items-center gap-2 rounded-full bg-[#DC3545] px-6 text-sm font-semibold text-white shadow-lg shadow-red-900/20 transition-colors hover:bg-[#C52E3D] ${focusRing}`}
          >
            <Square size={15} fill="currentColor" />
            Stop recording
          </button>
        </div>
      )}

      {sessionOpen && isStopping && (
        <div className="fixed bottom-5 right-5 z-50 flex h-12 items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-[#344054] shadow-lg sm:bottom-8 sm:right-8">
          <LoaderCircle size={17} className="animate-spin text-[#2563EB]" />
          Finishing recording...
        </div>
      )}
    </div>
  )
}

export default LectureNotes
