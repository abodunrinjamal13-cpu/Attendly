
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Copy,
  Check,
  Users,
  Clock3,
  Lock,
  LoaderCircle,
  AlertCircle,
  CheckCircle2,
  FileDown,
} from 'lucide-react'
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  HeadingLevel,
  BorderStyle,
  ShadingType,
  VerticalAlign,
} from 'docx'
import { supabase } from './lib/supabase'
import { LogoLockup } from './components/Logo'

type Submission = {
  id: string
  full_name: string
  matric_number: string | null
  registration_number: string | null
  department: string | null
  submitted_at: string
}

type Session = {
  courseName: string
  status: 'upcoming' | 'open' | 'closed'
  retentionHours: number
}

type Props = {
  token: string
}

function Management({ token }: Props) {
  const [session, setSession] = useState<Session | null>(null)
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [loading, setLoading] = useState(true)
  const [closing, setClosing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState(false)

  const errorRef = useRef<HTMLDivElement>(null)
  const messageRef = useRef<HTMLDivElement>(null)

  const loadAttendance = useCallback(async () => {
    setError('')

    try {
      const { data, error } = await supabase.functions.invoke(
        'manage-attendance',
        { body: { token, action: 'get' } },
      )

      if (error || !data?.success) {
        throw new Error(data?.error || 'Could not load attendance.')
      }

      setSession(data.session)
      setSubmissions(data.submissions ?? [])
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load attendance.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void loadAttendance()
  }, [loadAttendance])

  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }
  }, [error])

  useEffect(() => {
    if (message && messageRef.current) {
      messageRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }
  }, [message])

  const closeAttendance = async () => {
    if (!window.confirm('Are you sure you want to close attendance?')) return

    setClosing(true)
    setError('')
    setMessage('')

    try {
      const { data, error } = await supabase.functions.invoke(
        'manage-attendance',
        { body: { token, action: 'close' } },
      )

      if (error || !data?.success) {
        throw new Error(data?.error || 'Could not close attendance.')
      }

      setMessage('Attendance closed successfully.')
      await loadAttendance()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not close attendance.',
      )
    } finally {
      setClosing(false)
    }
  }

  const copyList = async () => {
    const list = submissions
      .map((student, index) => {
        const details = [
          `${index + 1}. ${student.full_name}`,
          student.matric_number,
          student.registration_number,
          student.department,
        ].filter(Boolean)

        return details.join(' | ')
      })
      .join('\n')

    try {
      await navigator.clipboard.writeText(list)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy the attendance list.')
    }
  }

  const exportWord = async () => {
    if (!session || submissions.length === 0) return

    setExporting(true)
    setError('')
    setMessage('')

    try {
      const border = {
        style: BorderStyle.SINGLE,
        size: 1,
        color: 'DCE3EC',
      }

      const borders = {
        top: border,
        bottom: border,
        left: border,
        right: border,
      }

      const headerCell = (text: string, width: number) =>
        new TableCell({
          width: { size: width, type: WidthType.DXA },
          shading: {
            type: ShadingType.CLEAR,
            fill: 'EFF4FF',
          },
          borders,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              children: [
                new TextRun({
                  text,
                  bold: true,
                  color: '1E40AF',
                  size: 18,
                }),
              ],
            }),
          ],
        })

      const dataCell = (text: string, width: number) =>
        new TableCell({
          width: { size: width, type: WidthType.DXA },
          borders,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: text || '—',
                  size: 17,
                  color: '334155',
                }),
              ],
            }),
          ],
        })

      const rows = submissions.map((student, index) => {
        const submittedAt = new Date(student.submitted_at)
        const submittedTime = Number.isNaN(submittedAt.getTime())
          ? '—'
          : submittedAt.toLocaleString('en-NG', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })

        return new TableRow({
          children: [
            dataCell(String(index + 1), 550),
            dataCell(student.full_name, 2050),
            dataCell(student.matric_number || '—', 1750),
            dataCell(student.registration_number || '—', 1900),
            dataCell(student.department || '—', 1500),
            dataCell(submittedTime, 2050),
          ],
        })
      })

      const table = new Table({
        width: {
          size: 100,
          type: WidthType.PERCENTAGE,
        },
        columnWidths: [550, 2050, 1750, 1900, 1500, 2050],
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              headerCell('No.', 550),
              headerCell('Full name', 2050),
              headerCell('Matric number', 1750),
              headerCell('Registration no.', 1900),
              headerCell('Department', 1500),
              headerCell('Submitted at', 2050),
            ],
          }),
          ...rows,
        ],
      })

      const doc = new Document({
        creator: 'Attendly - JML.DEV',
        title: `${session.courseName} Attendance`,
        description: 'Attendance record exported from Attendly.',
        sections: [
          {
            properties: {
              page: {
                size: {
                  orientation: 'landscape',
                },
                margin: {
                  top: 900,
                  bottom: 900,
                  left: 700,
                  right: 700,
                },
              },
            },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 100 },
                children: [
                  new TextRun({
                    text: 'Attendly',
                    bold: true,
                    size: 36,
                    color: '2563EB',
                  }),
                ],
              }),

              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 350 },
                children: [
                  new TextRun({
                    text: 'A JML.DEV Product',
                    size: 18,
                    color: '64748B',
                  }),
                ],
              }),

              new Paragraph({
                heading: HeadingLevel.HEADING_1,
                alignment: AlignmentType.CENTER,
                spacing: { after: 250 },
                children: [
                  new TextRun({
                    text: 'ATTENDANCE RECORD',
                    bold: true,
                    color: '0F172A',
                  }),
                ],
              }),

              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 120 },
                children: [
                  new TextRun({
                    text: session.courseName,
                    bold: true,
                    size: 25,
                    color: '1E293B',
                  }),
                ],
              }),

              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 350 },
                children: [
                  new TextRun({
                    text: `Total students: ${submissions.length}     |     Exported: ${new Date().toLocaleString('en-NG', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}`,
                    size: 18,
                    color: '64748B',
                  }),
                ],
              }),

              table,

              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 450 },
                children: [
                  new TextRun({
                    text: 'Generated with Attendly · JML.DEV',
                    size: 16,
                    color: '94A3B8',
                  }),
                ],
              }),
            ],
          },
        ],
      })

      const blob = await Packer.toBlob(doc)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')

      const filename =
        session.courseName
          .trim()
          .replace(/[^a-z0-9]+/gi, '-')
          .replace(/^-|-$/g, '')
          .toLowerCase() || 'attendance'

      link.href = url
      link.download = `${filename}-attendance-${new Date()
        .toISOString()
        .slice(0, 10)}.docx`

      document.body.appendChild(link)
      link.click()
      link.remove()

      window.setTimeout(() => URL.revokeObjectURL(url), 1000)

      setMessage('Word document exported successfully.')
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not export Word document: ${err.message}`
          : 'Could not export Word document.',
      )
    } finally {
      setExporting(false)
    }
  }

  const statusStyle = {
    open: 'bg-green-50 text-green-700',
    closed: 'bg-slate-100 text-slate-600',
    upcoming: 'bg-amber-50 text-amber-700',
  }

  if (loading) {
    return (
      <div className="app-shell flex h-dvh flex-col overflow-hidden bg-[#F8FAFC]">
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
          <div className="mx-auto max-w-2xl">
            <LogoLockup markSize={34} />
          </div>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <div className="text-center">
            <LoaderCircle className="mx-auto animate-spin text-blue-600" size={30} />
            <p className="mt-3 text-sm text-slate-500">Loading attendance...</p>
          </div>
        </div>
        <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-4 text-center">
          <p className="text-xs text-slate-400">
            © 2026 Attendly · A <span className="font-semibold text-slate-600">JML.DEV</span> Product
          </p>
        </footer>
      </div>
    )
  }

  if (!session) {
    return (
      <div className="app-shell flex h-dvh flex-col overflow-hidden bg-[#F8FAFC]">
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
          <div className="mx-auto max-w-2xl">
            <LogoLockup markSize={34} />
          </div>
        </header>
        <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8">
          <div
            ref={errorRef}
            className="mx-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center"
          >
            <AlertCircle className="mx-auto text-red-500" size={30} />
            <h2 className="mt-4 font-semibold text-slate-900">
              Unable to open management page
            </h2>
            <p className="mt-2 text-sm text-slate-500">{error}</p>
          </div>
        </main>
        <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-4 text-center">
          <p className="text-xs text-slate-400">
            © 2026 Attendly · A <span className="font-semibold text-slate-600">JML.DEV</span> Product
          </p>
        </footer>
      </div>
    )
  }

  return (
    <div className="app-shell flex h-dvh flex-col overflow-hidden bg-[#F8FAFC]">
      <header className="z-10 shrink-0 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="mx-auto max-w-2xl">
          <LogoLockup markSize={34} />
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 sm:py-8">
        <div className="mx-auto max-w-2xl pb-6">
          <section className="mb-6">
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-blue-600">
              Attendance management
            </p>
            <h2 className="text-2xl font-bold text-slate-900">
              {session.courseName}
            </h2>
            <span className={`mt-3 inline-flex rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusStyle[session.status]}`}>
              {session.status}
            </span>
          </section>

          {error && (
            <div
              ref={errorRef}
              className="mb-4 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            >
              <AlertCircle size={18} className="shrink-0" />
              {error}
            </div>
          )}

          {message && (
            <div
              ref={messageRef}
              className="mb-4 flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-700"
            >
              <CheckCircle2 size={18} />
              {message}
            </div>
          )}

          <section className="mb-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <Users className="text-blue-600" size={20} />
              <p className="mt-4 text-2xl font-bold text-slate-900">
                {submissions.length}
              </p>
              <p className="mt-1 text-xs text-slate-500">Students present</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <Clock3 className="text-blue-600" size={20} />
              <p className="mt-4 text-2xl font-bold text-slate-900">
                {session.retentionHours}h
              </p>
              <p className="mt-1 text-xs text-slate-500">Record retention</p>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-slate-900">
                  Attendance list
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Sorted alphabetically
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void exportWord()}
                  disabled={submissions.length === 0 || exporting}
                  className="flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  {exporting ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <FileDown size={15} />
                  )}
                  {exporting ? 'Exporting...' : 'Export Word'}
                </button>

                <button
                  type="button"
                  onClick={() => void copyList()}
                  disabled={submissions.length === 0}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {copied ? 'Copied' : 'Copy list'}
                </button>
              </div>
            </div>

            {submissions.length === 0 ? (
              <div className="py-12 text-center">
                <Users className="mx-auto text-slate-300" size={30} />
                <p className="mt-3 text-sm font-medium text-slate-700">
                  No students yet
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Submitted attendance will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {submissions.map((student, index) => (
                  <div key={student.id} className="flex gap-3 py-4">
                    <span className="pt-0.5 text-xs text-slate-400">
                      {index + 1}.
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800">
                        {student.full_name}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                        {student.matric_number && <span>{student.matric_number}</span>}
                        {student.registration_number && <span>{student.registration_number}</span>}
                        {student.department && <span>{student.department}</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadAttendance()}
              className="mt-4 w-full rounded-xl border border-slate-200 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Refresh attendance
            </button>
          </section>
        </div>
      </main>

      <footer className="z-10 shrink-0 border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-2xl">
          {session.status === 'open' ? (
            <button
              type="button"
              onClick={() => void closeAttendance()}
              disabled={closing}
              className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-3.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {closing ? (
                <LoaderCircle size={17} className="animate-spin" />
              ) : (
                <Lock size={17} />
              )}
              {closing ? 'Closing attendance...' : 'Close attendance'}
            </button>
          ) : (
            <p className="mb-3 text-center text-sm text-slate-500">
              {session.status === 'closed'
                ? 'This attendance session is closed.'
                : 'Attendance has not opened yet.'}
            </p>
          )}

          <p className="text-center text-xs text-slate-400">
            © 2026 Attendly · A{' '}
            <span className="font-semibold text-slate-600">JML.DEV</span>{' '}
            Product
          </p>
        </div>
      </footer>
    </div>
  )
}

export default Management
