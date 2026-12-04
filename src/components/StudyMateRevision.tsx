
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  LoaderCircle,
  RotateCw,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'

type StudyDocument = {
  id: string
  title: string
  status: 'uploaded' | 'processing' | 'ready' | 'failed'
}

type RevisionType = 'flashcards' | 'multiple_choice' | 'theory' | 'mixed'
type QuestionType = 'flashcard' | 'multiple_choice' | 'short_answer' | 'true_false'
type SelfRating = 'got_it' | 'need_practice'

type RevisionSet = {
  id: string
  title: string
  quiz_type: RevisionType
  document_id: string | null
  created_at: string
}

type RevisionQuestion = {
  id: string
  quiz_id: string
  question_type: QuestionType
  question: string
  options: unknown
  correct_answer: string | null
  explanation: string | null
  position: number
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:ring-offset-1'

const typeLabels: Record<RevisionType, string> = {
  flashcards: 'Flashcards',
  multiple_choice: 'Multiple choice',
  theory: 'Theory questions',
  mixed: 'Mixed practice',
}

function optionsFor(question: RevisionQuestion): string[] {
  return Array.isArray(question.options)
    ? question.options.filter(
        (item): item is string => typeof item === 'string',
      )
    : []
}

function formatDate(date: string) {
  const parsed = new Date(date)

  if (Number.isNaN(parsed.getTime())) return 'Recently created'

  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed)
}

function sameAnswer(
  a: string | null | undefined,
  b: string | null | undefined,
) {
  return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()
}

function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[13px] font-medium text-[#3A4456]">
        {label}
      </span>

      <span className="relative block">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-full appearance-none rounded-lg border border-[#D5DBE6] bg-white px-3 pr-9 text-[13px] text-[#1A2233] outline-none transition-colors focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
        >
          {children}
        </select>

        <ChevronDown
          size={15}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#8A93A3]"
        />
      </span>
    </label>
  )
}

export default function StudyMateRevision({
  documents,
}: {
  documents: StudyDocument[]
}) {
  const readyDocuments = useMemo(
    () => documents.filter((doc) => doc.status === 'ready'),
    [documents],
  )

  const [documentId, setDocumentId] = useState('')
  const [resourceType, setResourceType] = useState<RevisionType>('flashcards')
  const [questionCount, setQuestionCount] = useState('10')

  const [sets, setSets] = useState<RevisionSet[]>([])
  const [questions, setQuestions] = useState<RevisionQuestion[]>([])
  const [selectedSetId, setSelectedSetId] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)

  const [completed, setCompleted] = useState(false)

  // Keep individual question progress instead of resetting it on navigation.
  const [revealedQuestions, setRevealedQuestions] = useState<
    Record<string, boolean>
  >({})

  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({})
  const [submittedAnswers, setSubmittedAnswers] = useState<
    Record<string, string>
  >({})

  const [selfRatings, setSelfRatings] = useState<
    Record<string, SelfRating>
  >({})

  const [loadingSets, setLoadingSets] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [loadingQuestions, setLoadingQuestions] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const selectedSetIdRef = useRef('')

  useEffect(() => {
    selectedSetIdRef.current = selectedSetId
  }, [selectedSetId])

  const selectedSet = sets.find((set) => set.id === selectedSetId) ?? null

  const activeQuestion = questions[activeIndex] ?? null
  const activeOptions = activeQuestion ? optionsFor(activeQuestion) : []

  const isFlashcard = activeQuestion?.question_type === 'flashcard'

  const isChoice =
    activeQuestion?.question_type === 'multiple_choice' ||
    activeQuestion?.question_type === 'true_false'

  const isRevealed = activeQuestion
    ? !!revealedQuestions[activeQuestion.id]
    : false

  const selectedAnswer = activeQuestion
    ? draftAnswers[activeQuestion.id] ?? ''
    : ''

  const submittedAnswer = activeQuestion
    ? submittedAnswers[activeQuestion.id]
    : undefined

  const selfRating = activeQuestion
    ? selfRatings[activeQuestion.id]
    : undefined

  const correct =
    !!activeQuestion &&
    !!submittedAnswer &&
    sameAnswer(submittedAnswer, activeQuestion.correct_answer)

  const progress =
    questions.length > 0 ? ((activeIndex + 1) / questions.length) * 100 : 0

  const attemptedCount = questions.filter((question) => {
    const hasSubmitted = submittedAnswers[question.id] !== undefined
    const hasRated = selfRatings[question.id] !== undefined

    return hasSubmitted || hasRated
  }).length

  const checkedCount = questions.filter(
    (question) => submittedAnswers[question.id] !== undefined,
  ).length

  const correctCount = questions.filter((question) => {
    const answer = submittedAnswers[question.id]

    return (
      answer !== undefined &&
      sameAnswer(answer, question.correct_answer)
    )
  }).length

  const accuracy =
    checkedCount > 0 ? Math.round((correctCount / checkedCount) * 100) : null

  const loadSets = useCallback(
    async (preferredId?: string, silent = false) => {
      if (!silent) setLoadingSets(true)
      setError('')

      try {
        const { data: userData, error: userError } =
          await supabase.auth.getUser()

        if (userError) throw userError

        if (!userData.user) {
          throw new Error('Your session could not be found.')
        }

        const { data, error: setsError } = await supabase
          .from('study_quizzes')
          .select('id, title, quiz_type, document_id, created_at')
          .eq('user_id', userData.user.id)
          .order('created_at', { ascending: false })

        if (setsError) throw setsError

        const result = (data ?? []) as RevisionSet[]

        setSets(result)

        const currentId = selectedSetIdRef.current

        const nextId =
          (preferredId && result.some((item) => item.id === preferredId)
            ? preferredId
            : '') ||
          (result.some((item) => item.id === currentId)
            ? currentId
            : result[0]?.id || '')

        setSelectedSetId(nextId)

        return result
      } catch (err) {
        console.error('Revision sets could not be loaded:', err)

        setError(
          err instanceof Error
            ? err.message
            : 'Could not load saved revision sets.',
        )

        return null
      } finally {
        setLoadingSets(false)
      }
    },
    [],
  )

  const loadQuestions = useCallback(async (quizId: string) => {
    if (!quizId) {
      setQuestions([])
      return
    }

    setLoadingQuestions(true)
    setError('')
    setCompleted(false)

    try {
      const { data, error: questionsError } = await supabase
        .from('study_quiz_questions')
        .select(
          'id, quiz_id, question_type, question, options, correct_answer, explanation, position',
        )
        .eq('quiz_id', quizId)
        .order('position', { ascending: true })

      if (questionsError) throw questionsError

      setQuestions((data ?? []) as RevisionQuestion[])
      setActiveIndex(0)

      // Each new revision set starts with a clean session.
      setRevealedQuestions({})
      setDraftAnswers({})
      setSubmittedAnswers({})
      setSelfRatings({})
    } catch (err) {
      console.error('Revision questions could not be loaded:', err)

      setError(
        err instanceof Error
          ? err.message
          : 'Could not load this revision set.',
      )

      setQuestions([])
    } finally {
      setLoadingQuestions(false)
    }
  }, [])

  useEffect(() => {
    if (!documentId && readyDocuments.length > 0) {
      setDocumentId(readyDocuments[0].id)
    }
  }, [documentId, readyDocuments])

  useEffect(() => {
    void loadSets()
  }, [loadSets])

  useEffect(() => {
    if (selectedSetId) {
      void loadQuestions(selectedSetId)
    } else {
      setQuestions([])
    }
  }, [selectedSetId, loadQuestions])

  // Keyboard navigation. Ignore arrow keys while the user is typing.
  useEffect(() => {
    if (completed || questions.length === 0 || loadingQuestions) return

    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target

      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      ) {
        return
      }

      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault()

        if (activeIndex > 0) {
          goToQuestion(activeIndex - 1)
        }
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault()

        if (activeIndex < questions.length - 1) {
          goToQuestion(activeIndex + 1)
        } else {
          setCompleted(true)
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeIndex, completed, loadingQuestions, questions])

  async function refreshSets() {
    setRefreshing(true)

    try {
      await loadSets(undefined, true)
    } finally {
      setRefreshing(false)
    }
  }

  async function generateRevision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!documentId || generating) return

    const count = Number(questionCount)

    if (!Number.isInteger(count) || count < 5 || count > 20) {
      setError('Choose between 5 and 20 questions.')
      return
    }

    setGenerating(true)
    setError('')
    setSuccess('')

    try {
      const { data, error: invokeError } =
        await supabase.functions.invoke('generate-study-revision', {
          body: {
            documentId,
            resourceType,
            questionCount: count,
          },
        })

      if (invokeError) {
        let message = invokeError.message

        const response = (invokeError as { context?: unknown }).context

        if (response instanceof Response) {
          try {
            const payload = await response.clone().json()

            if (typeof payload?.error === 'string') {
              message = payload.error
            }
          } catch {
            // Keep the original invocation message.
          }
        }

        throw new Error(message || 'Revision generation failed.')
      }

      if (data?.error) throw new Error(data.error)

      if (!data?.quizId) {
        throw new Error('The generated revision set was not saved.')
      }

      await loadSets(data.quizId, true)

      setSuccess('Your revision set has been generated and saved.')
    } catch (err) {
      console.error('Revision generation failed:', err)

      setError(
        err instanceof Error
          ? err.message
          : 'Could not generate revision materials.',
      )
    } finally {
      setGenerating(false)
    }
  }

  function goToQuestion(index: number) {
    if (index < 0 || index >= questions.length) return

    setActiveIndex(index)
    setCompleted(false)
  }

  function toggleReveal() {
    if (!activeQuestion) return

    setRevealedQuestions((current) => ({
      ...current,
      [activeQuestion.id]: !current[activeQuestion.id],
    }))
  }

  function selectAnswer(answer: string) {
    if (!activeQuestion || isRevealed) return

    setDraftAnswers((current) => ({
      ...current,
      [activeQuestion.id]: answer,
    }))
  }

  function submitAnswer() {
    if (!activeQuestion || !selectedAnswer || !isChoice) return

    setSubmittedAnswers((current) => ({
      ...current,
      [activeQuestion.id]: selectedAnswer,
    }))

    setRevealedQuestions((current) => ({
      ...current,
      [activeQuestion.id]: true,
    }))
  }

  function rateQuestion(rating: SelfRating) {
    if (!activeQuestion) return

    setSelfRatings((current) => ({
      ...current,
      [activeQuestion.id]: rating,
    }))
  }

  function restartRevision() {
    setSubmittedAnswers({})
    setDraftAnswers({})
    setRevealedQuestions({})
    setSelfRatings({})
    setActiveIndex(0)
    setCompleted(false)
  }

  function switchRevision(setId: string) {
    if (setId === selectedSetId) return

    setSelectedSetId(setId)
  }

  function goNext() {
    if (activeIndex === questions.length - 1) {
      setCompleted(true)
    } else {
      goToQuestion(activeIndex + 1)
    }
  }

  const isLast = activeIndex === questions.length - 1
  const awaitingCheck = isChoice && !isRevealed

  const primaryButton = `inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none ${focusRing}`

  const outlineButton = `inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#D5DBE6] bg-white px-4 text-[13px] font-semibold text-[#1A2233] transition-colors hover:bg-[#F7F8FA] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none ${focusRing}`

  const gotItButton = `inline-flex h-10 items-center justify-center gap-2 rounded-lg border px-3 text-[12px] font-semibold transition-colors ${focusRing}`

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-[#1A2233]">
          Revision
        </h2>

        <p className="mt-1 text-xs text-[#8A93A3]">
          Generate flashcards and practice questions from your materials.
        </p>
      </div>

      {/* Generation setup */}
      <form
        onSubmit={(event) => void generateRevision(event)}
        className="rounded-xl border border-[#E3E7EE] bg-white"
      >
        <div className="border-b border-[#EEF0F4] px-4 py-4 sm:px-6">
          <h3 className="text-sm font-semibold text-[#1A2233]">
            Create revision materials
          </h3>

          <p className="mt-1 text-xs leading-5 text-[#8A93A3]">
            Choose a document and the kind of practice you want.
          </p>
        </div>

        <div className="p-4 sm:p-6">
          {readyDocuments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D5DBE6] bg-[#FAFBFC] px-4 py-8 text-center">
              <p className="text-sm font-semibold text-[#1A2233]">
                No ready materials yet
              </p>

              <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-[#6B7486]">
                Upload and process a PDF or DOCX in Materials before
                generating revision materials.
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_170px]">
                <SelectField
                  label="Source document"
                  value={documentId}
                  onChange={setDocumentId}
                >
                  {readyDocuments.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                    </option>
                  ))}
                </SelectField>

                <SelectField
                  label="Revision type"
                  value={resourceType}
                  onChange={(value) =>
                    setResourceType(value as RevisionType)
                  }
                >
                  <option value="flashcards">Flashcards</option>
                  <option value="multiple_choice">Multiple choice</option>
                  <option value="theory">Theory questions</option>
                  <option value="mixed">Mixed practice</option>
                </SelectField>

                <SelectField
                  label="Questions"
                  value={questionCount}
                  onChange={setQuestionCount}
                >
                  {[5, 10, 15, 20].map((count) => (
                    <option key={count} value={count}>
                      {count} questions
                    </option>
                  ))}
                </SelectField>
              </div>

              <div className="mt-5 flex flex-col gap-3 border-t border-[#EEF0F4] pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-5 text-[#8A93A3]">
                  Generated sets are saved to your account.
                </p>

                <button
                  type="submit"
                  disabled={generating || !documentId}
                  className={`${primaryButton} w-full sm:w-auto`}
                >
                  {generating && (
                    <LoaderCircle size={15} className="animate-spin" />
                  )}

                  {generating ? 'Generating...' : 'Generate'}
                </button>
              </div>
            </>
          )}
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <p>{error}</p>

          <button
            type="button"
            onClick={() => setError('')}
            className={`shrink-0 rounded p-0.5 ${focusRing}`}
            aria-label="Dismiss error"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {success && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          <p>{success}</p>

          <button
            type="button"
            onClick={() => setSuccess('')}
            className={`shrink-0 rounded p-0.5 ${focusRing}`}
            aria-label="Dismiss message"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Saved sets and practice */}
      <div className="overflow-hidden rounded-xl border border-[#E3E7EE] bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-[#EEF0F4] px-4 py-4 sm:px-6">
          <div>
            <h3 className="text-sm font-semibold text-[#1A2233]">
              Revision library
            </h3>

            <p className="mt-1 text-xs text-[#8A93A3]">
              Your saved practice sets.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshSets()}
            disabled={loadingSets || refreshing}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#E3E7EE] px-3 text-xs font-semibold text-[#45516A] transition-colors hover:bg-[#F7F8FA] disabled:opacity-50 motion-reduce:transition-none ${focusRing}`}
          >
            <RotateCw
              size={13}
              className={refreshing ? 'animate-spin' : ''}
            />
            Refresh
          </button>
        </div>

        {loadingSets ? (
          <div className="flex min-h-36 items-center justify-center">
            <LoaderCircle size={20} className="animate-spin text-[#2563EB]" />
          </div>
        ) : sets.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-semibold text-[#1A2233]">
              No revision sets yet
            </p>

            <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-[#6B7486]">
              Generate a set from one of your ready documents and it will
              appear here.
            </p>
          </div>
        ) : (
          <div>
            <div className="border-b border-[#EEF0F4] bg-[#FAFBFC] px-4 py-3 sm:px-6">
              <div className="flex gap-2 overflow-x-auto">
                {sets.map((set) => {
                  const isSelected = selectedSetId === set.id

                  return (
                    <button
                      key={set.id}
                      type="button"
                      onClick={() => switchRevision(set.id)}
                      aria-pressed={isSelected}
                      className={`min-w-[180px] max-w-[240px] shrink-0 rounded-lg border bg-white px-3.5 py-2.5 text-left transition-colors motion-reduce:transition-none ${focusRing} ${
                        isSelected
                          ? 'border-[#2563EB]'
                          : 'border-[#E3E7EE] hover:border-[#C3CCDB]'
                      }`}
                    >
                      <span className="block truncate text-[13px] font-medium text-[#1A2233]">
                        {set.title}
                      </span>

                      <span className="mt-0.5 block truncate text-[11px] text-[#8A93A3]">
                        {typeLabels[set.quiz_type] || 'Practice'} ·{' '}
                        {formatDate(set.created_at)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="min-w-0 p-4 sm:p-6 lg:p-8">
              {!selectedSet ? (
                <p className="py-8 text-center text-sm text-[#6B7486]">
                  Choose a revision set to begin.
                </p>
              ) : loadingQuestions ? (
                <div className="flex min-h-64 items-center justify-center gap-3 text-xs text-[#8A93A3]">
                  <LoaderCircle
                    size={18}
                    className="animate-spin text-[#2563EB]"
                  />
                  Loading questions...
                </div>
              ) : questions.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-semibold text-[#1A2233]">
                    No questions in this set
                  </p>

                  <p className="mt-1 text-xs text-[#6B7486]">
                    Try generating a new revision set.
                  </p>
                </div>
              ) : completed ? (
                <div className="mx-auto max-w-lg py-10 text-center sm:py-12">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EFF5FF] text-[#2563EB]">
                    <Check size={22} />
                  </div>

                  <h4 className="mt-4 text-xl font-semibold tracking-tight text-[#1A2233]">
                    Set complete
                  </h4>

                  <p className="mt-2 text-sm leading-6 text-[#6B7486]">
                    You have reached the end of this revision set. Take a
                    moment to review your progress.
                  </p>

                  <dl className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#E3E7EE] bg-[#EEF0F4] sm:grid-cols-4">
                    <div className="bg-white px-2 py-4">
                      <dd className="text-xl font-semibold tabular-nums text-[#1A2233]">
                        {questions.length}
                      </dd>
                      <dt className="mt-1 text-[11px] text-[#8A93A3]">
                        Total
                      </dt>
                    </div>

                    <div className="bg-white px-2 py-4">
                      <dd className="text-xl font-semibold tabular-nums text-[#1A2233]">
                        {attemptedCount}
                      </dd>
                      <dt className="mt-1 text-[11px] text-[#8A93A3]">
                        Attempted
                      </dt>
                    </div>

                    <div className="bg-white px-2 py-4">
                      <dd className="text-xl font-semibold tabular-nums text-[#1A2233]">
                        {correctCount}
                      </dd>
                      <dt className="mt-1 text-[11px] text-[#8A93A3]">
                        Correct
                      </dt>
                    </div>

                    <div className="bg-white px-2 py-4">
                      <dd className="text-xl font-semibold tabular-nums text-[#1A2233]">
                        {accuracy !== null ? `${accuracy}%` : '–'}
                      </dd>
                      <dt className="mt-1 text-[11px] text-[#8A93A3]">
                        Accuracy
                      </dt>
                    </div>
                  </dl>

                  <p className="mt-3 text-[11px] leading-5 text-[#8A93A3]">
                    Accuracy is calculated from checked multiple-choice and
                    true/false answers. Self-rated questions are counted as
                    attempted, not objectively scored.
                  </p>

                  <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => goToQuestion(questions.length - 1)}
                      className={outlineButton}
                    >
                      <ArrowLeft size={15} />
                      Review last question
                    </button>

                    <button
                      type="button"
                      onClick={restartRevision}
                      className={primaryButton}
                    >
                      <RotateCw size={14} />
                      Start again
                    </button>
                  </div>
                </div>
              ) : activeQuestion ? (
                <div className="mx-auto w-full max-w-3xl">
                  {/* Progress */}
                  <div className="mb-5">
                    <div className="mb-2.5 flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-[#3A4456]">
                        {typeLabels[selectedSet.quiz_type] || 'Revision'}
                      </span>

                      <span className="tabular-nums text-[#8A93A3]">
                        Question {activeIndex + 1} of {questions.length}
                      </span>
                    </div>

                    <div
                      className="h-1 overflow-hidden rounded-full bg-[#EDF0F5]"
                      role="progressbar"
                      aria-label="Revision progress"
                      aria-valuemin={0}
                      aria-valuemax={questions.length}
                      aria-valuenow={activeIndex + 1}
                    >
                      <div
                        className="h-full rounded-full bg-[#2563EB] transition-[width] duration-300 motion-reduce:transition-none"
                        style={{ width: `${progress}%` }}
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px] text-[#8A93A3]">
                      <span>{attemptedCount} of {questions.length} attempted</span>
                      <span>Use ← → to navigate</span>
                    </div>
                  </div>

                  {/* Question card */}
                  <div className="rounded-xl border border-[#E3E7EE] bg-white">
                    <div className="px-5 py-7 sm:px-8 sm:py-9">
                      <div className="mb-5">
                        <span className="inline-flex items-center rounded-md bg-[#F1F5FF] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#2563EB]">
                          {isFlashcard
                            ? 'Flashcard'
                            : isChoice
                              ? 'Choose an answer'
                              : 'Theory question'}
                        </span>
                      </div>

                      <h4 className="whitespace-pre-wrap text-lg font-medium leading-8 tracking-tight text-[#1A2233] sm:text-xl sm:leading-9">
                        {activeQuestion.question}
                      </h4>

                      {/* Multiple choice options */}
                      {isChoice && (
                        <div className="mt-7 space-y-2.5">
                          {activeOptions.map((option, index) => {
                            const isSelected = (submittedAnswer ?? selectedAnswer) === option

                            const isCorrectOption =
                              isRevealed &&
                              sameAnswer(option, activeQuestion.correct_answer)

                            const isWrongSelection =
                              isRevealed && isSelected && !isCorrectOption

                            return (
                              <button
                                key={`${activeQuestion.id}-${index}`}
                                type="button"
                                disabled={isRevealed}
                                onClick={() => selectAnswer(option)}
                                className={`flex min-h-[52px] w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors motion-reduce:transition-none ${focusRing} ${
                                  isCorrectOption
                                    ? 'border-emerald-300 bg-emerald-50'
                                    : isWrongSelection
                                      ? 'border-red-300 bg-red-50'
                                      : isSelected
                                        ? 'border-[#2563EB] bg-[#F5F8FF]'
                                        : 'border-[#E3E7EE] bg-white hover:border-[#B8C6E0] hover:bg-[#FAFBFD]'
                                }`}
                              >
                                <span className="w-4 shrink-0 text-xs font-medium text-[#8A93A3]">
                                  {String.fromCharCode(65 + index)}
                                </span>

                                <span
                                  className={`min-w-0 flex-1 text-sm leading-6 ${
                                    isCorrectOption
                                      ? 'font-medium text-emerald-900'
                                      : isWrongSelection
                                        ? 'font-medium text-red-900'
                                        : 'text-[#273247]'
                                  }`}
                                >
                                  {option}
                                </span>

                                {isCorrectOption && (
                                  <Check
                                    size={16}
                                    className="shrink-0 text-emerald-600"
                                  />
                                )}

                                {isWrongSelection && (
                                  <X
                                    size={16}
                                    className="shrink-0 text-red-600"
                                  />
                                )}
                              </button>
                            )
                          })}
                        </div>
                      )}

                      {/* Answer and explanation */}
                      {isRevealed && (
                        <div
                          className={`mt-6 rounded-lg border px-4 py-3.5 ${
                            isChoice
                              ? correct
                                ? 'border-emerald-200 bg-emerald-50/60'
                                : 'border-amber-200 bg-amber-50/60'
                              : 'border-[#E3E7EE] bg-[#FAFBFC]'
                          }`}
                        >
                          <p
                            className={`text-xs font-semibold ${
                              isChoice
                                ? correct
                                  ? 'text-emerald-800'
                                  : 'text-amber-800'
                                : 'text-[#3A4456]'
                            }`}
                          >
                            {isFlashcard
                              ? 'Answer'
                              : isChoice
                                ? correct
                                  ? 'Correct answer'
                                  : 'Review the correct answer'
                                : 'Suggested answer'}
                          </p>

                          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#273247]">
                            {activeQuestion.correct_answer ||
                              'No answer was provided.'}
                          </p>

                          {activeQuestion.explanation && (
                            <div className="mt-3 border-t border-black/5 pt-3">
                              <p className="mb-1 text-xs font-medium text-[#8A93A3]">
                                Explanation
                              </p>

                              <p className="whitespace-pre-wrap text-[13px] leading-6 text-[#59657A]">
                                {activeQuestion.explanation}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Self-assessment for flashcards and theory */}
                      {isRevealed && !isChoice && (
                        <div className="mt-5 rounded-lg border border-[#E3E7EE] bg-white p-4">
                          <p className="text-xs font-semibold text-[#3A4456]">
                            How well did you know this?
                          </p>

                          <p className="mt-1 text-[11px] leading-5 text-[#8A93A3]">
                            Your choice helps you identify what needs more
                            revision.
                          </p>

                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => rateQuestion('got_it')}
                              aria-pressed={selfRating === 'got_it'}
                              className={`${gotItButton} ${
                                selfRating === 'got_it'
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : 'border-[#E3E7EE] bg-white text-[#45516A] hover:bg-[#F7F8FA]'
                              }`}
                            >
                              <Check size={15} />
                              Got it
                            </button>

                            <button
                              type="button"
                              onClick={() => rateQuestion('need_practice')}
                              aria-pressed={selfRating === 'need_practice'}
                              className={`${gotItButton} ${
                                selfRating === 'need_practice'
                                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                                  : 'border-[#E3E7EE] bg-white text-[#45516A] hover:bg-[#F7F8FA]'
                              }`}
                            >
                              <RotateCw size={14} />
                              Need more practice
                            </button>
                          </div>

                          {selfRating && (
                            <p className="mt-2 text-[11px] text-[#8A93A3]">
                              {selfRating === 'got_it'
                                ? 'Marked as understood.'
                                : 'Marked for more practice.'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Navigation */}
                    <div className="flex flex-col gap-3 border-t border-[#EEF0F4] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
                      <button
                        type="button"
                        onClick={() => goToQuestion(activeIndex - 1)}
                        disabled={activeIndex === 0}
                        className={outlineButton}
                      >
                        <ArrowLeft size={15} />
                        Previous
                      </button>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        {awaitingCheck ? (
                          <button
                            type="button"
                            onClick={submitAnswer}
                            disabled={!selectedAnswer}
                            className={primaryButton}
                          >
                            <Check size={15} />
                            Check answer
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={toggleReveal}
                            className={outlineButton}
                          >
                            {isRevealed
                              ? 'Hide answer'
                              : isFlashcard
                                ? 'Reveal answer'
                                : 'Show answer'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={goNext}
                          className={
                            awaitingCheck ? outlineButton : primaryButton
                          }
                        >
                          {isLast ? 'Finish' : 'Next'}
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
