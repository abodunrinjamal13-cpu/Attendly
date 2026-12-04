
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  BookOpen,
  FileText,
  FileUp,
  Library,
  LoaderCircle,
  MessageSquare,
  Plus,
  RotateCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { supabase } from './lib/supabase'
import StudyMateDocumentReader from './components/StudyMateDocumentReader'
import StudyMateRevision from './components/StudyMateRevision'

type StudyDocument = {
  id: string
  title: string
  original_file_name: string
  storage_path: string
  mime_type: string
  file_size_bytes: number
  status: 'uploaded' | 'processing' | 'ready' | 'failed'
  created_at: string
  processing_started_at: string | null
}

type StudySource = {
  chunk_id: string
  document_id: string
  title: string
  file_name: string
  page_number: number | null
}

type StudyChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  sources?: StudySource[]
}

type StudyConversation = {
  id: string
  title: string
  updated_at: string
}

type WorkspaceTab = 'materials' | 'assistant' | 'revision' | 'library'
type WelcomeStage = 'checking' | 'name' | 'welcome' | 'ready'

const MAX_FILE_SIZE = 20 * 1024 * 1024
const POLL_INTERVAL_MS = 5000
const STALE_PROCESSING_MS = 10 * 60 * 1000
const MAX_AUTO_ATTEMPTS = 2

const PDF_MIME = 'application/pdf'
const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const ACCEPTED_TYPES = [PDF_MIME, DOCX_MIME]

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-1'

const listColumns = 'xl:grid-cols-[minmax(0,1fr)_150px_110px_96px_190px]'

const starterPrompts = [
  'Explain an important topic from my notes.',
  'Summarise the main ideas in my materials.',
  'What should I understand before my exam?',
]

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function getFileTitle(name: string) {
  return name.replace(/\.(pdf|docx)$/i, '').trim() || 'Untitled document'
}

function isStale(doc: StudyDocument) {
  const timestamp = doc.processing_started_at || doc.created_at
  return Date.now() - new Date(timestamp).getTime() >= STALE_PROCESSING_MS
}

function typeLabel(doc: StudyDocument) {
  return doc.mime_type === PDF_MIME ? 'PDF' : 'DOCX'
}

function StatusLabel({
  status,
  stale,
  working,
}: {
  status: StudyDocument['status']
  stale: boolean
  working: boolean
}) {
  const base = 'inline-flex items-center gap-2 text-xs text-[#3A4456]'
  const dot = (color: string) => (
    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${color}`} />
  )

  if (status === 'ready') {
    return <span className={base}>{dot('bg-emerald-500')}Ready</span>
  }

  if (status === 'failed') {
    return <span className={base}>{dot('bg-red-500')}Processing failed</span>
  }

  if (status === 'processing' && stale) {
    return <span className={base}>{dot('bg-amber-500')}Needs attention</span>
  }

  if (working || status === 'processing') {
    return (
      <span className={base}>
        <LoaderCircle size={12} className="animate-spin text-[#2563EB]" />
        Processing
      </span>
    )
  }

  return <span className={base}>{dot('bg-[#B5BCC9]')}Awaiting processing</span>
}

export default function StudyMate({
  onChatModeChange,
}: {
  onChatModeChange?: (open: boolean) => void
}) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('materials')
  const [studentName, setStudentName] = useState('')
  const [nameInput, setNameInput] = useState('')
  const [welcomeStage, setWelcomeStage] = useState<WelcomeStage>('checking')
  const [savingName, setSavingName] = useState(false)

  const [documents, setDocuments] = useState<StudyDocument[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [readingDocument, setReadingDocument] = useState<StudyDocument | null>(
    null,
  )

  const [conversationId, setConversationId] = useState<string | null>(null)
  const [chatMessages, setChatMessages] = useState<StudyChatMessage[]>([])
  const [chatInput, setChatInput] = useState('')
  const [askingQuestion, setAskingQuestion] = useState(false)
  const [chatError, setChatError] = useState('')

  const [conversations, setConversations] = useState<StudyConversation[]>([])
  const [loadingConversations, setLoadingConversations] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const inFlightRef = useRef<Set<string>>(new Set())
  const autoAttemptsRef = useRef<Map<string, number>>(new Map())
  const messagesRef = useRef<HTMLDivElement>(null)
  const chatRequestRef = useRef(false)
  const chatModeRef = useRef(onChatModeChange)

  useEffect(() => {
    chatModeRef.current = onChatModeChange
  })

  useEffect(() => {
    chatModeRef.current?.(activeTab === 'assistant')

    return () => {
      chatModeRef.current?.(false)
    }
  }, [activeTab])

  useEffect(() => {
    let cancelled = false

    async function checkStudentName() {
      try {
        const { data, error } = await supabase.auth.getUser()

        if (error) throw error
        if (!data.user) throw new Error('Your session could not be found.')

        const savedName = data.user.user_metadata?.full_name

        if (typeof savedName === 'string' && savedName.trim()) {
          if (!cancelled) {
            setStudentName(savedName.trim())
            setWelcomeStage('ready')
          }
        } else if (!cancelled) {
          setWelcomeStage('name')
        }
      } catch (err) {
        console.error('StudyMate welcome check failed:', err)

        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'We could not load your StudyMate profile.',
          )
          setWelcomeStage('name')
        }
      }
    }

    void checkStudentName()

    return () => {
      cancelled = true
    }
  }, [])

  const loadDocuments = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)

    try {
      const { data: userData, error: userError } =
        await supabase.auth.getUser()

      if (userError) throw userError
      if (!userData.user) throw new Error('Your session could not be found.')

      const { data, error: documentsError } = await supabase
        .from('study_documents')
        .select(
          'id, title, original_file_name, storage_path, mime_type, file_size_bytes, status, created_at, processing_started_at',
        )
        .eq('user_id', userData.user.id)
        .order('created_at', { ascending: false })

      if (documentsError) throw documentsError

      const result = (data ?? []) as StudyDocument[]
      setDocuments(result)
      return result
    } catch (err) {
      console.error('StudyMate document loading failed:', err)

      if (!silent) {
        setError(
          err instanceof Error
            ? err.message
            : 'We could not load your course materials.',
        )
      }

      return null
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  const loadConversations = useCallback(async () => {
    setLoadingConversations(true)

    try {
      const { data: userData, error: userError } =
        await supabase.auth.getUser()

      if (userError) throw userError
      if (!userData.user) throw new Error('Your session could not be found.')

      const { data, error: conversationsError } = await supabase
        .from('study_conversations')
        .select('id, title, updated_at')
        .eq('user_id', userData.user.id)
        .order('updated_at', { ascending: false })

      if (conversationsError) throw conversationsError

      const result = (data ?? []) as StudyConversation[]
      setConversations(result)

      return result
    } catch (err) {
      console.error('StudyMate conversation loading failed:', err)
      setChatError(
        err instanceof Error
          ? err.message
          : 'We could not load your saved conversations.',
      )
      return null
    } finally {
      setLoadingConversations(false)
    }
  }, [])

  const processDocument = useCallback(
    async (documentId: string) => {
      if (inFlightRef.current.has(documentId)) return

      inFlightRef.current.add(documentId)
      setProcessingId(documentId)
      setError('')
      setSuccess('')

      try {
        const { data, error: processingError } =
          await supabase.functions.invoke('process-study-document', {
            body: { documentId },
          })

        if (processingError) {
          let message = processingError.message

          try {
            const response = processingError.context as Response | undefined
            if (response) {
              const body = await response.clone().json()
              if (body?.error) message = body.error
            }
          } catch {
            // Retain the original invocation error.
          }

          throw new Error(message || 'Document processing failed.')
        }

        if (data?.error) throw new Error(data.error)

        setSuccess('Your document is ready for StudyMate.')
      } catch (err) {
        console.error('StudyMate processing failed:', err)
        setError(
          err instanceof Error
            ? err.message
            : 'We could not process this document. Your file is still saved.',
        )
      } finally {
        inFlightRef.current.delete(documentId)
        setProcessingId((current) =>
          current === documentId ? null : current,
        )
        await loadDocuments(true)
      }
    },
    [loadDocuments],
  )

  const recoverFrom = useCallback(
    async (list: StudyDocument[]) => {
      for (const doc of list) {
        const needsRecovery =
          doc.status === 'uploaded' ||
          (doc.status === 'processing' && isStale(doc))

        if (!needsRecovery) continue
        if (inFlightRef.current.has(doc.id)) continue

        const attempts = autoAttemptsRef.current.get(doc.id) ?? 0
        if (attempts >= MAX_AUTO_ATTEMPTS) continue

        autoAttemptsRef.current.set(doc.id, attempts + 1)
        await processDocument(doc.id)
      }
    },
    [processDocument],
  )

  useEffect(() => {
    let cancelled = false

    async function start() {
      const initial = await loadDocuments()
      if (initial && !cancelled) await recoverFrom(initial)
    }

    void start()

    const interval = window.setInterval(() => {
      if (document.hidden) return
      void (async () => {
        const latest = await loadDocuments(true)
        if (latest && !cancelled) await recoverFrom(latest)
      })()
    }, POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [loadDocuments, recoverFrom])

  async function saveStudentName() {
    const name = nameInput.trim()

    if (name.length < 2 || name.length > 40) {
      setError('Please enter a name between 2 and 40 characters.')
      return
    }

    setSavingName(true)
    setError('')

    try {
      const { data, error } = await supabase.auth.getUser()

      if (error) throw error
      if (!data.user) throw new Error('Your session could not be found.')

      const { error: updateError } = await supabase.auth.updateUser({
        data: {
          ...data.user.user_metadata,
          full_name: name,
        },
      })

      if (updateError) throw updateError

      setStudentName(name)
      setWelcomeStage('welcome')
    } catch (err) {
      console.error('StudyMate name saving failed:', err)
      setError(
        err instanceof Error
          ? err.message
          : 'We could not save your name. Please try again.',
      )
    } finally {
      setSavingName(false)
    }
  }

  async function handleUpload(file?: File) {
    if (!file || uploading) return

    setError('')
    setSuccess('')

    const extension = file.name.split('.').pop()?.toLowerCase()
    const isAccepted =
      ACCEPTED_TYPES.includes(file.type) ||
      (extension === 'pdf' && file.type === '') ||
      (extension === 'docx' && file.type === '')

    if (!isAccepted || !['pdf', 'docx'].includes(extension ?? '')) {
      setError('Please choose a PDF or DOCX document.')
      return
    }

    if (file.size === 0) {
      setError('This file appears to be empty.')
      return
    }

    if (file.size > MAX_FILE_SIZE) {
      setError('This file is too large. The maximum size is 20 MB.')
      return
    }

    setUploading(true)

    let uploadedPath: string | null = null
    let databaseRecordCreated = false
    let documentId: string | null = null

    try {
      const { data: userData, error: userError } =
        await supabase.auth.getUser()

      if (userError) throw userError
      if (!userData.user) throw new Error('Your session could not be found.')

      const userId = userData.user.id
      documentId = crypto.randomUUID()
      const safeName = file.name.replace(/[^\w.-]+/g, '_')
      const storagePath = `${userId}/${documentId}/${safeName}`
      const mimeType = extension === 'pdf' ? PDF_MIME : DOCX_MIME

      const { error: uploadError } = await supabase.storage
        .from('study-materials')
        .upload(storagePath, file, {
          contentType: mimeType,
          upsert: false,
        })

      if (uploadError) throw uploadError

      uploadedPath = storagePath

      const { error: insertError } = await supabase
        .from('study_documents')
        .insert({
          id: documentId,
          user_id: userId,
          title: getFileTitle(file.name),
          original_file_name: file.name,
          storage_path: storagePath,
          mime_type: mimeType,
          file_size_bytes: file.size,
          status: 'uploaded',
        })

      if (insertError) throw insertError

      databaseRecordCreated = true
      setSuccess('Document uploaded. Preparing it for StudyMate...')
      await loadDocuments(true)
    } catch (err) {
      console.error('StudyMate upload failed:', err)

      if (uploadedPath && !databaseRecordCreated) {
        const { error: cleanupError } = await supabase.storage
          .from('study-materials')
          .remove([uploadedPath])

        if (cleanupError) {
          console.error('Uploaded file cleanup failed:', cleanupError)
        }
      }

      setError(
        err instanceof Error
          ? err.message
          : 'We could not upload this document. Please try again.',
      )
      return
    } finally {
      setUploading(false)

      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }

    if (documentId && databaseRecordCreated) {
      await processDocument(documentId)
    }
  }

  function openDocument(doc: StudyDocument) {
    setError('')
    setReadingDocument(doc)
  }

  async function deleteDocument(doc: StudyDocument) {
    setDeletingId(doc.id)
    setError('')
    setSuccess('')

    try {
      const { data, error: deleteError } =
        await supabase.functions.invoke('delete-study-document', {
          body: { documentId: doc.id },
        })

      if (deleteError) {
        let message = deleteError.message

        try {
          const response = deleteError.context as Response | undefined
          if (response) {
            const body = await response.clone().json()
            if (body?.error) message = body.error
          }
        } catch {
          // Keep original invocation error.
        }

        throw new Error(message || 'Document deletion failed.')
      }

      if (data?.error) throw new Error(data.error)

      setConfirmDeleteId(null)
      setSuccess('Document deleted.')
      await loadDocuments(true)
    } catch (err) {
      console.error('StudyMate document deletion failed:', err)
      setError(
        err instanceof Error
          ? err.message
          : 'We could not delete this document. Please try again.',
      )
    } finally {
      setDeletingId(null)
    }
  }

  async function sendQuestion(questionOverride?: string) {
    const question = (questionOverride ?? chatInput).trim()

    if (!question || chatRequestRef.current) return

    if (question.length > 2000) {
      setChatError('Your question must be 2,000 characters or fewer.')
      return
    }

    chatRequestRef.current = true
    setChatError('')
    setChatInput('')
    setAskingQuestion(true)

    const pendingMessageId = crypto.randomUUID()

    setChatMessages((current) => [
      ...current,
      {
        id: pendingMessageId,
        role: 'user',
        content: question,
      },
    ])

    try {
      const { data, error: invokeError } =
        await supabase.functions.invoke('ask-study-question', {
          body: {
            question,
            conversationId,
          },
        })

      if (invokeError) {
        let readableError =
          'JML AI could not answer right now. Please try again.'

        const context = (invokeError as { context?: unknown }).context

        if (context instanceof Response) {
          try {
            const errorData = await context.clone().json()
            if (typeof errorData.error === 'string') {
              readableError = errorData.error
            }
          } catch {
            // Keep the default message.
          }
        }

        throw new Error(readableError)
      }

      if (data?.error) throw new Error(data.error)

      if (!data?.answer || !data?.conversationId) {
        throw new Error(
          'JML AI returned an incomplete response. Please try again.',
        )
      }

      setConversationId(data.conversationId)
      void loadConversations()

      setChatMessages((current) => [
        ...current,
        {
          id: data.assistantMessageId || crypto.randomUUID(),
          role: 'assistant',
          content: data.answer,
          sources: Array.isArray(data.sources) ? data.sources : [],
        },
      ])
    } catch (err) {
      setChatMessages((current) =>
        current.filter((message) => message.id !== pendingMessageId),
      )
      setChatInput(question)
      setChatError(
        err instanceof Error
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      chatRequestRef.current = false
      setAskingQuestion(false)
    }
  }

  async function openConversation(id: string) {
    if (askingQuestion || loadingMessages) return

    setLoadingMessages(true)
    setChatError('')

    try {
      const { data: userData, error: userError } =
        await supabase.auth.getUser()

      if (userError) throw userError
      if (!userData.user) throw new Error('Your session could not be found.')

      const { data, error: messagesError } = await supabase
        .from('study_messages')
        .select('id, role, content, sources')
        .eq('conversation_id', id)
        .eq('user_id', userData.user.id)
        .order('created_at', { ascending: true })

      if (messagesError) throw messagesError

      const restoredMessages: StudyChatMessage[] = (data ?? [])
        .filter(
          (message) =>
            message.role === 'user' || message.role === 'assistant',
        )
        .map((message) => ({
          id: message.id,
          role: message.role as 'user' | 'assistant',
          content: message.content,
          sources: Array.isArray(message.sources)
            ? (message.sources as StudySource[])
            : [],
        }))

      setConversationId(id)
      setChatMessages(restoredMessages)
      setChatInput('')
      setChatError('')
      setActiveTab('assistant')
    } catch (err) {
      console.error('StudyMate conversation opening failed:', err)
      setChatError(
        err instanceof Error
          ? err.message
          : 'We could not open this conversation.',
      )
    } finally {
      setLoadingMessages(false)
    }
  }

  useEffect(() => {
    let cancelled = false

    async function restoreLatestConversation() {
      const savedConversations = await loadConversations()

      if (cancelled || !savedConversations?.length) return

      const latest = savedConversations[0]

      const { data: userData, error: userError } =
        await supabase.auth.getUser()

      if (cancelled || userError || !userData.user) return

      const { data, error: messagesError } = await supabase
        .from('study_messages')
        .select('id, role, content, sources')
        .eq('conversation_id', latest.id)
        .eq('user_id', userData.user.id)
        .order('created_at', { ascending: true })

      if (cancelled || messagesError) {
        if (messagesError) {
          console.error(
            'Latest conversation restoration failed:',
            messagesError,
          )
        }
        return
      }

      const restoredMessages: StudyChatMessage[] = (data ?? [])
        .filter(
          (message) =>
            message.role === 'user' || message.role === 'assistant',
        )
        .map((message) => ({
          id: message.id,
          role: message.role as 'user' | 'assistant',
          content: message.content,
          sources: Array.isArray(message.sources)
            ? (message.sources as StudySource[])
            : [],
        }))

      if (cancelled || restoredMessages.length === 0) return

      setConversationId(latest.id)
      setChatMessages(restoredMessages)
      setActiveTab('assistant')
    }

    void restoreLatestConversation()

    return () => {
      cancelled = true
    }
  }, [loadConversations])

  function startNewChat() {
    if (askingQuestion) return
    setConversationId(null)
    setChatMessages([])
    setChatInput('')
    setChatError('')
  }

  useEffect(() => {
    const container = messagesRef.current
    if (!container) return
    container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
  }, [chatMessages, askingQuestion, activeTab])

  const query = search.trim().toLowerCase()

  const filteredDocuments = documents.filter((doc) =>
    `${doc.title} ${doc.original_file_name}`.toLowerCase().includes(query),
  )

  const readyCount = documents.filter((doc) => doc.status === 'ready').length

  const tabs: {
    id: WorkspaceTab
    label: string
    icon: typeof BookOpen
    soon?: boolean
  }[] = [
    { id: 'materials', label: 'Materials', icon: BookOpen },
    { id: 'assistant', label: 'Assistant', icon: MessageSquare },
    { id: 'revision', label: 'Revision', icon: FileText },
    { id: 'library', label: 'Library', icon: Library },
  ]

  if (welcomeStage !== 'ready') {
    return (
      <div className="mx-auto flex min-h-[70vh] w-full max-w-[480px] flex-col justify-center px-5 py-12">
        <section className="w-full rounded-xl border border-[#E3E7EE] bg-white p-7 sm:p-9">
          {welcomeStage === 'checking' && (
            <div className="flex items-center gap-3 text-sm text-[#6B7486]">
              <LoaderCircle size={16} className="animate-spin text-[#2563EB]" />
              Preparing StudyMate...
            </div>
          )}

          {welcomeStage === 'name' && (
            <>
              <h1 className="text-xl font-semibold tracking-tight text-[#1A2233]">
                Welcome to StudyMate
              </h1>

              <p className="mt-2 text-sm leading-6 text-[#6B7486]">
                What should we call you?
              </p>

              <form
                className="mt-6"
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveStudentName()
                }}
              >
                <label
                  htmlFor="studymate-name"
                  className="mb-1.5 block text-[13px] font-medium text-[#3A4456]"
                >
                  Your name
                </label>

                <input
                  id="studymate-name"
                  value={nameInput}
                  onChange={(event) => setNameInput(event.target.value)}
                  maxLength={40}
                  autoComplete="given-name"
                  placeholder="Enter your name"
                  className="h-11 w-full rounded-lg border border-[#D5DBE6] px-3.5 text-sm outline-none transition-colors placeholder:text-[#9AA3B2] focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                  required
                />

                <button
                  type="submit"
                  disabled={savingName || nameInput.trim().length < 2}
                  className={`mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] text-[13.5px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${focusRing}`}
                >
                  {savingName && (
                    <LoaderCircle size={15} className="animate-spin" />
                  )}
                  {savingName ? 'Saving...' : 'Continue'}
                </button>
              </form>
            </>
          )}

          {welcomeStage === 'welcome' && (
            <>
              <h1 className="text-xl font-semibold tracking-tight text-[#1A2233]">
                JML welcomes you to StudyMate, {studentName.split(' ')[0]}.
              </h1>

              <p className="mt-3 text-sm leading-6 text-[#6B7486]">
                StudyMate is built to help you understand difficult topics,
                make sense of your course materials and prepare confidently
                for your exams.
              </p>

              <blockquote className="mt-6 border-l-2 border-[#D5DBE6] pl-4">
                <p className="text-sm leading-6 text-[#45516A]">
                  Built with students in mind. Study smarter, understand
                  better, and make every study session count.
                </p>
                <footer className="mt-2 text-xs text-[#8A93A3]">
                  JML, the creator
                </footer>
              </blockquote>

              <button
                type="button"
                onClick={() => setWelcomeStage('ready')}
                className={`mt-7 h-10 w-full rounded-lg bg-[#2563EB] text-[13.5px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] motion-reduce:transition-none ${focusRing}`}
              >
                Get started
              </button>
            </>
          )}

          {error && (
            <p role="alert" className="mt-4 text-sm text-red-600">
              {error}
            </p>
          )}
        </section>

        <p className="mt-5 text-center text-xs text-[#A3ABB8]">
          A JML.DEV product
        </p>
      </div>
    )
  }

  const chatOpen = activeTab === 'assistant'
  const bannerSpacing = chatOpen ? 'max-md:mx-4 max-md:mt-3' : ''

  return (
    <div
      className={
        chatOpen
          ? 'fixed inset-0 z-[100] flex h-[100dvh] min-h-0 w-full max-w-none flex-col overflow-hidden bg-white'
          : 'mx-auto w-full max-w-[1280px] px-5 pb-12 pt-8 sm:px-8 lg:px-10 lg:pt-12'
      }
    >
      <header className={`mb-8 shrink-0 ${chatOpen ? 'hidden' : ''}`}>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight text-[#1A2233] sm:text-[30px]">
              StudyMate
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-6 text-[#6B7486]">
              {studentName
                ? `Welcome back, ${studentName.split(' ')[0]}. Your course materials are below.`
                : 'Bring your course materials together and make studying easier.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-[13.5px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${focusRing}`}
          >
            {uploading ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <FileUp size={16} strokeWidth={1.9} />
            )}
            {uploading ? 'Uploading...' : 'Add materials'}
          </button>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept={`.pdf,.docx,${PDF_MIME},${DOCX_MIME}`}
        className="hidden"
        onChange={(event) => void handleUpload(event.target.files?.[0])}
      />

      <nav
        className={`mb-7 shrink-0 gap-1 overflow-x-auto border-b border-[#E6E9EF] ${
          chatOpen ? 'hidden' : 'flex'
        }`}
        aria-label="StudyMate sections"
      >
        {tabs.map(({ id, label, icon: Icon, soon }) => {
          const selected = activeTab === id

          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id)
                if (id === 'library') void loadConversations()
              }}
              aria-current={selected ? 'page' : undefined}
              className={`relative flex shrink-0 items-center gap-2 px-4 py-3 text-[13px] font-medium transition-colors motion-reduce:transition-none ${focusRing} ${
                selected
                  ? 'text-[#1A2233]'
                  : 'text-[#6B7486] hover:text-[#1A2233]'
              }`}
            >
              <Icon size={16} strokeWidth={selected ? 2 : 1.7} />
              {label}
              {soon && (
                <span className="text-[11px] font-normal text-[#9AA3B2]">
                  Soon
                </span>
              )}
              {selected && (
                <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[#1A2233]" />
              )}
            </button>
          )
        })}
      </nav>

      {error && (
        <div
          role="alert"
          className={`mb-5 flex shrink-0 items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 ${bannerSpacing}`}
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Dismiss error"
            className={`rounded ${focusRing}`}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {success && (
        <div
          role="status"
          className={`mb-5 flex shrink-0 items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 ${bannerSpacing}`}
        >
          <p>{success}</p>
          <button
            type="button"
            onClick={() => setSuccess('')}
            aria-label="Dismiss message"
            className={`rounded ${focusRing}`}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {activeTab === 'materials' && (
        <section>
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[#1A2233]">
                Your materials
              </h2>
              <p className="mt-1 text-xs text-[#8A93A3]">
                {documents.length}{' '}
                {documents.length === 1 ? 'document' : 'documents'} · PDF and
                DOCX, up to 20 MB · Private to your account
              </p>
            </div>

            <div className="relative w-full sm:max-w-[260px]">
              <Search
                size={15}
                strokeWidth={1.8}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9AA3B2]"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search materials"
                aria-label="Search materials"
                className="h-10 w-full rounded-lg border border-[#E3E7EE] bg-white pl-9 pr-3 text-[13px] outline-none transition-colors placeholder:text-[#9AA3B2] focus:border-[#8BAEF6] focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>
          </div>

          {loading ? (
            <div className="flex min-h-[180px] items-center justify-center rounded-xl border border-[#E3E7EE] bg-white">
              <LoaderCircle size={20} className="animate-spin text-[#2563EB]" />
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="rounded-xl border border-[#E3E7EE] bg-white px-6 py-14 text-center">
              <h3 className="text-sm font-semibold text-[#1A2233]">
                {search ? 'No matching materials' : 'No materials yet'}
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-5 text-[#6B7486]">
                {search
                  ? 'Try another search term.'
                  : 'Upload a lecture note, handout or reading to get started.'}
              </p>
              {!search && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`mt-4 rounded text-[13px] font-semibold text-[#2563EB] hover:text-[#1D4ED8] ${focusRing}`}
                >
                  Add materials
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#E3E7EE] bg-white">
              <div
                className={`hidden gap-x-4 border-b border-[#EEF0F4] bg-[#FAFBFC] px-4 py-2.5 text-[11.5px] font-medium text-[#8A93A3] xl:grid ${listColumns}`}
              >
                <span>Name</span>
                <span>Status</span>
                <span>Size</span>
                <span>Added</span>
                <span className="text-right">Actions</span>
              </div>

              <ul className="divide-y divide-[#EEF0F4]">
                {filteredDocuments.map((doc) => {
                  const isProcessing = processingId === doc.id
                  const stale = doc.status === 'processing' && isStale(doc)
                  const canRetry =
                    doc.status === 'failed' ||
                    doc.status === 'uploaded' ||
                    stale
                  const confirming = confirmDeleteId === doc.id
                  const deleting = deletingId === doc.id

                  return (
                    <li
                      key={doc.id}
                      className={`grid gap-x-4 gap-y-3 px-4 py-4 xl:items-center xl:py-3.5 ${listColumns}`}
                    >
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm font-medium text-[#1A2233]"
                          title={doc.title}
                        >
                          {doc.title}
                        </p>
                        <p
                          className="mt-0.5 truncate text-xs text-[#8A93A3]"
                          title={doc.original_file_name}
                        >
                          {doc.original_file_name}
                        </p>
                        <p className="mt-1 text-xs tabular-nums text-[#8A93A3] xl:hidden">
                          {typeLabel(doc)} · {formatSize(doc.file_size_bytes)} ·{' '}
                          {formatDate(doc.created_at)}
                        </p>
                      </div>

                      <div>
                        <StatusLabel
                          status={doc.status}
                          stale={stale}
                          working={isProcessing}
                        />
                      </div>

                      <p className="hidden text-xs tabular-nums text-[#6B7486] xl:block">
                        {typeLabel(doc)} · {formatSize(doc.file_size_bytes)}
                      </p>

                      <p className="hidden text-xs tabular-nums text-[#6B7486] xl:block">
                        {formatDate(doc.created_at)}
                      </p>

                      {!confirming && (
                        <div className="flex items-center gap-2 xl:justify-end">
                          <button
                            type="button"
                            onClick={() => openDocument(doc)}
                            disabled={deleting}
                            className={`h-8 rounded-lg border border-[#D5DBE6] bg-white px-3 text-xs font-semibold text-[#1A2233] transition-colors hover:bg-[#F7F8FA] disabled:opacity-60 motion-reduce:transition-none ${focusRing}`}
                          >
                            Open
                          </button>

                          {canRetry && (
                            <button
                              type="button"
                              onClick={() => void processDocument(doc.id)}
                              disabled={
                                processingId !== null || deletingId !== null
                              }
                              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-[#2563EB] transition-colors hover:bg-[#F3F7FF] disabled:opacity-50 motion-reduce:transition-none ${focusRing}`}
                            >
                              {isProcessing ? (
                                <LoaderCircle
                                  size={13}
                                  className="animate-spin"
                                />
                              ) : (
                                <RotateCw size={13} />
                              )}
                              Retry
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(doc.id)}
                            disabled={deletingId !== null || isProcessing}
                            aria-label={`Delete ${doc.title}`}
                            title="Delete"
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8A93A3] transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 motion-reduce:transition-none ${focusRing}`}
                          >
                            <Trash2 size={15} strokeWidth={1.8} />
                          </button>
                        </div>
                      )}

                      {confirming && (
                        <div className="col-span-full flex flex-col gap-3 rounded-lg border border-red-100 bg-red-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="text-[13px] leading-5 text-red-800">
                            Delete this document? The uploaded file will be
                            removed. Saved notes and quizzes will be kept.
                          </p>
                          <div className="flex shrink-0 gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={deleting}
                              className={`h-8 rounded-lg border border-[#E3E7EE] bg-white px-3 text-xs font-semibold text-[#3A4456] transition-colors hover:bg-[#F7F8FA] disabled:opacity-60 motion-reduce:transition-none ${focusRing}`}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteDocument(doc)}
                              disabled={deletingId !== null}
                              className={`flex h-8 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60 motion-reduce:transition-none ${focusRing}`}
                            >
                              {deleting && (
                                <LoaderCircle
                                  size={13}
                                  className="animate-spin"
                                />
                              )}
                              {deleting ? 'Deleting...' : 'Delete'}
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </section>
      )}

      
      {activeTab === 'assistant' && (
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
          {/* Fixed chat header */}
          <div className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-3 border-b border-[#E9EDF3] bg-white/95 px-4 pb-3 pt-[calc(12px+env(safe-area-inset-top))] backdrop-blur-md sm:px-7 sm:py-4">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('materials')}
                aria-label="Back to StudyMate"
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#344054] transition-colors hover:bg-[#F1F4F9] ${focusRing}`}
              >
                <ArrowLeft size={21} />
              </button>

              <div className="min-w-0">
                <h2 className="truncate text-[14px] font-semibold text-[#172033] sm:text-[15px]">
                  JML AI
                </h2>
                <p className="truncate text-[11px] text-[#8993A4] sm:text-xs">
                  Your personal study assistant
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={startNewChat}
              disabled={askingQuestion}
              className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-[#E3E8F0] px-3.5 text-xs font-semibold text-[#344054] transition-colors hover:bg-[#F7F9FC] disabled:cursor-not-allowed disabled:opacity-50 sm:h-10 sm:px-4 sm:text-[13px] ${focusRing}`}
            >
              <Plus size={15} />
              <span>New chat</span>
            </button>
          </div>

          {/* Scrollable conversation */}
          <div
            ref={messagesRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-smooth"
          >
            <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 py-7 sm:px-8 sm:py-10 lg:px-12">
              {chatMessages.length === 0 && (
                <div className="my-auto flex w-full flex-col justify-center py-10">
                  <div className="mx-auto w-full max-w-2xl">
                    <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF4FF] text-[#2563EB]">
                      <MessageSquare size={23} />
                    </div>

                    <h3 className="text-2xl font-semibold tracking-tight text-[#172033] sm:text-3xl">
                      What would you like to learn?
                    </h3>

                    <p className="mt-3 max-w-xl text-sm leading-7 text-[#788397] sm:text-[15px]">
                      Ask JML AI anything about your uploaded course materials.
                      You can request explanations, summaries or help preparing
                      for your exams.
                    </p>

                    <div className="mt-8 grid gap-3 sm:grid-cols-2">
                      {starterPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendQuestion(prompt)}
                          disabled={askingQuestion}
                          className={`group flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-[#E5EAF1] bg-white p-4 text-left text-[13px] leading-6 text-[#475467] transition-all hover:border-[#B9CCF4] hover:bg-[#F8FAFF] hover:shadow-sm disabled:opacity-50 ${focusRing}`}
                        >
                          <span>{prompt}</span>
                          <ArrowUp
                            size={16}
                            className="shrink-0 rotate-45 text-[#98A2B3] transition-colors group-hover:text-[#2563EB]"
                          />
                        </button>
                      ))}
                    </div>

                    {readyCount === 0 && (
                      <p className="mt-6 rounded-xl bg-[#F8FAFC] px-4 py-3 text-xs leading-6 text-[#788397]">
                        None of your materials are ready yet. Upload and
                        process a document to get answers based on it.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {chatMessages.map((message) =>
  message.role === 'user' ? (
    <div
      key={message.id}
      className="mb-7 flex justify-end"
    >
      <div className="max-w-[90%] rounded-3xl rounded-br-md bg-[#EFF4FF] px-4 py-3 text-[#172033] sm:max-w-[75%] sm:px-5 sm:py-3.5">
        <p className="whitespace-pre-wrap break-words text-[14px] leading-7 sm:text-[15px]">
          {message.content}
        </p>
      </div>
    </div>
  ) : (
    <div
      key={message.id}
      className="mb-9 w-full"
    >
      <div className="mb-3">
        <span className="text-sm font-semibold text-[#172033]">
          JML AI
        </span>
      </div>

      <div className="pl-0 sm:pl-10">
        <div className="max-w-4xl whitespace-pre-wrap break-words text-[14px] leading-8 text-[#344054] sm:text-[15px]">
          {message.content}
        </div>

        {message.sources && message.sources.length > 0 && (
          <div className="mt-7 border-t border-[#E9EDF3] pt-4">
            <div className="mb-3 flex items-center gap-2">
              <BookOpen
                size={15}
                className="text-[#667085]"
              />
              <p className="text-xs font-semibold text-[#475467]">
                Sources from your materials
              </p>
            </div>

                          <div className="flex flex-wrap gap-2">
                            {message.sources
                              .filter(
                                (source, index, all) =>
                                  all.findIndex(
                                    (item) =>
                                      item.document_id === source.document_id &&
                                      item.page_number === source.page_number,
                                  ) === index,
                              )
                              .map((source) => (
                                <div
                                  key={`${source.document_id}-${source.page_number ?? 'unknown'}`}
                                  className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[#E5EAF1] bg-[#F8FAFC] px-3 py-2 text-xs text-[#59657A]"
                                >
                                  <FileText
                                    size={13}
                                    className="shrink-0 text-[#2563EB]"
                                  />
                                  <span className="truncate">
                                    {source.title || source.file_name}
                                  </span>
                                  {source.page_number && (
                                    <span className="shrink-0 text-[#98A2B3]">
                                      Page {source.page_number}
                                    </span>
                                  )}
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ),
              )}

              {askingQuestion && (
                <div className="mb-6 flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EFF4FF] text-[#2563EB]">
                    <MessageSquare size={15} />
                  </div>

                  <div className="flex items-center gap-2 text-[13px] text-[#8993A4]">
                    <LoaderCircle
                      size={15}
                      className="animate-spin text-[#2563EB]"
                    />
                    JML AI is thinking...
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Chat error */}
          {chatError && (
            <div
              role="alert"
              className="mx-auto flex w-full max-w-5xl shrink-0 items-start justify-between gap-3 px-4 pb-3 sm:px-8 lg:px-12"
            >
              <div className="flex flex-1 items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                <p>{chatError}</p>
                <button
                  type="button"
                  onClick={() => setChatError('')}
                  aria-label="Dismiss chat error"
                  className={`rounded ${focusRing}`}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {/* Fixed bottom composer */}
          <div className="z-20 shrink-0 border-t border-[#E9EDF3] bg-white px-3 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 sm:px-8 sm:pb-5 sm:pt-4">
            <form
              className="mx-auto w-full max-w-4xl"
              onSubmit={(event) => {
                event.preventDefault()
                void sendQuestion()
              }}
            >
              <div className="flex items-end gap-2 rounded-2xl border border-[#DCE3ED] bg-white p-2.5 shadow-[0_2px_12px_rgba(16,24,40,0.04)] transition-all focus-within:border-[#9AB8F5] focus-within:ring-4 focus-within:ring-[#2563EB]/[0.07] sm:rounded-3xl sm:p-3">
                <textarea
                  value={chatInput}
                  onChange={(event) => setChatInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault()
                      void sendQuestion()
                    }
                  }}
                  placeholder="Message JML AI..."
                  aria-label="Message JML AI"
                  rows={2}
                  maxLength={2000}
                  disabled={askingQuestion}
                  className="max-h-40 min-h-[46px] flex-1 resize-none bg-transparent px-2 py-2.5 text-[14px] leading-6 text-[#344054] outline-none placeholder:text-[#98A2B3] disabled:opacity-60 sm:text-[15px]"
                />

                <button
                  type="submit"
                  disabled={askingQuestion || !chatInput.trim()}
                  aria-label="Send message"
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white transition-all hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-40 sm:h-11 sm:w-11 ${focusRing}`}
                >
                  {askingQuestion ? (
                    <LoaderCircle size={17} className="animate-spin" />
                  ) : (
                    <ArrowUp size={19} strokeWidth={2.2} />
                  )}
                </button>
              </div>

              <p className="mt-2 hidden text-center text-[11px] text-[#A3ABB8] sm:block">
                Enter to send · Shift + Enter for a new line
              </p>
            </form>
          </div>
        </section>
      )}


      {activeTab === 'revision' && (
        <StudyMateRevision documents={documents} />
      )}

      {activeTab === 'library' && (
        <section>
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#1A2233]">
                Your Library
              </h2>
              <p className="mt-1 text-xs text-[#8A93A3]">
                Your saved JML AI conversations
              </p>
            </div>

            <button
              type="button"
              onClick={() => void loadConversations()}
              disabled={loadingConversations}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border border-[#E3E7EE] px-3 text-xs font-semibold text-[#45516A] hover:bg-[#F7F8FA] disabled:opacity-50 ${focusRing}`}
            >
              <RotateCw
                size={13}
                className={loadingConversations ? 'animate-spin' : ''}
              />
              Refresh
            </button>
          </div>

          {chatError && (
            <div
              role="alert"
              className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
            >
              <p>{chatError}</p>
              <button
                type="button"
                onClick={() => setChatError('')}
                aria-label="Dismiss library error"
                className={`rounded ${focusRing}`}
              >
                <X size={14} />
              </button>
            </div>
          )}

          {loadingConversations ? (
            <div className="flex min-h-[160px] items-center justify-center rounded-xl border border-[#E3E7EE] bg-white">
              <LoaderCircle
                size={20}
                className="animate-spin text-[#2563EB]"
              />
            </div>
          ) : conversations.length === 0 ? (
            <div className="rounded-xl border border-[#E3E7EE] bg-white px-6 py-14 text-center">
              <MessageSquare
                size={24}
                className="mx-auto text-[#9AA3B2]"
              />
              <h3 className="mt-3 text-sm font-semibold text-[#1A2233]">
                No saved conversations yet
              </h3>
              <p className="mt-1.5 text-[13px] text-[#6B7486]">
                Your conversations with JML AI will appear here.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('assistant')}
                className={`mt-4 text-[13px] font-semibold text-[#2563EB] hover:text-[#1D4ED8] ${focusRing}`}
              >
                Start chatting
              </button>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#E3E7EE] bg-white">
              <ul className="divide-y divide-[#EEF0F4]">
                {conversations.map((conversation) => (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      onClick={() => void openConversation(conversation.id)}
                      disabled={loadingMessages || askingQuestion}
                      className={`flex w-full items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-[#F8FAFD] disabled:opacity-50 ${focusRing}`}
                    >

                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[#1A2233]">
                          {conversation.title || 'Untitled conversation'}
                        </span>
                        <span className="mt-1 block text-xs text-[#8A93A3]">
                          Last updated {formatDate(conversation.updated_at)}
                        </span>
                      </span>

                      {loadingMessages && (
                        <LoaderCircle
                          size={16}
                          className="shrink-0 animate-spin text-[#2563EB]"
                        />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {readingDocument && (
        <StudyMateDocumentReader
          title={readingDocument.title}
          fileName={readingDocument.original_file_name}
          storagePath={readingDocument.storage_path}
          mimeType={readingDocument.mime_type}
          onClose={() => setReadingDocument(null)}
        />
      )}
    </div>
  )
}


