import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  X,
  LoaderCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { Document, Page, pdfjs } from 'react-pdf'
import { renderAsync } from 'docx-preview'
import { supabase } from '../lib/supabase'

import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

type Props = {
  title: string
  fileName: string
  storagePath: string
  mimeType: string
  onClose: () => void
}

export default function StudyMateDocumentReader({
  title,
  fileName,
  storagePath,
  mimeType,
  onClose,
}: Props) {
  const docxContainerRef = useRef<HTMLDivElement>(null)
  const readerScrollRef = useRef<HTMLDivElement>(null)
  const pdfContentRef = useRef<HTMLDivElement>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [objectUrl, setObjectUrl] = useState('')
  const [pageCount, setPageCount] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [docxProgress, setDocxProgress] = useState(0)
  const [pageWidth, setPageWidth] = useState(760)

  const isPdf = mimeType === 'application/pdf'

  useEffect(() => {
    let cancelled = false
    let temporaryUrl = ''

    async function loadDocument() {
      try {
        setLoading(true)
        setError('')
        setPageCount(0)
        setCurrentPage(1)

        const { data, error: signedUrlError } = await supabase.storage
          .from('study-materials')
          .createSignedUrl(storagePath, 300)

        if (signedUrlError) throw signedUrlError

        const response = await fetch(data.signedUrl)

        if (!response.ok) {
          throw new Error('Could not download the document.')
        }

        const blob = await response.blob()
        temporaryUrl = URL.createObjectURL(blob)

        if (cancelled) {
          URL.revokeObjectURL(temporaryUrl)
          return
        }

        setObjectUrl(temporaryUrl)

        if (!isPdf) {
          if (!docxContainerRef.current) {
            throw new Error('The document preview could not be initialized.')
          }

          await renderAsync(blob, docxContainerRef.current, undefined, {
            className: 'docx-preview',
            inWrapper: true,
            ignoreWidth: false,
            ignoreHeight: false,
            breakPages: true,
            renderHeaders: true,
            renderFooters: true,
            renderFootnotes: true,
            renderEndnotes: true,
          })

          if (cancelled) return

          setPageCount(0)
          setDocxProgress(0)
        }
      } catch (err) {
        console.error('StudyMate reader failed:', err)

        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'We could not display this document.',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadDocument()

    return () => {
      cancelled = true
      if (temporaryUrl) URL.revokeObjectURL(temporaryUrl)
    }
  }, [storagePath, isPdf])

  useEffect(() => {
    const container = pdfContentRef.current

    if (!isPdf || !container) return

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width

      if (width) {
        setPageWidth(Math.max(280, Math.min(1100, width - 16)))
      }
    })

    observer.observe(container)

    return () => observer.disconnect()
  }, [isPdf])

  useEffect(() => {
    const scrollContainer = readerScrollRef.current

    if (!scrollContainer || loading || error) return

    const container = scrollContainer

    if (!isPdf) {
      function updateDocxProgress() {
        const maxScroll =
          container.scrollHeight - container.clientHeight

        const progress =
          maxScroll <= 0
            ? 100
            : Math.round(
                (container.scrollTop / maxScroll) * 100,
              )

        setDocxProgress(Math.max(0, Math.min(100, progress)))
      }

      updateDocxProgress()
      container.addEventListener('scroll', updateDocxProgress, {
        passive: true,
      })

      return () => {
        container.removeEventListener('scroll', updateDocxProgress)
      }
    }

    if (pageCount === 0) return

    const pages = container.querySelectorAll<HTMLElement>(
      '[data-reader-page]',
    )

    if (!pages.length) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visiblePages = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) => b.intersectionRatio - a.intersectionRatio,
          )

        if (visiblePages.length > 0) {
          const page = Number(
            (visiblePages[0].target as HTMLElement).dataset.readerPage,
          )

          if (page) setCurrentPage(page)
        }
      },
      {
        root: container,
        threshold: [0.1, 0.25, 0.5, 0.75],
      },
    )

    pages.forEach((page) => observer.observe(page))

    return () => observer.disconnect()
  }, [pageCount, loading, error, isPdf, objectUrl])

  function handlePdfLoad({ numPages }: { numPages: number }) {
    setPageCount(numPages)
    setCurrentPage(1)
  }

  function goToPage(page: number) {
    const safePage = Math.max(1, Math.min(pageCount, page))

    const target = readerScrollRef.current?.querySelector<HTMLElement>(
      `[data-reader-page="${safePage}"]`,
    )

    if (target) {
      target.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })

      setCurrentPage(safePage)
    }
  }

  function downloadDocument() {
    if (!objectUrl) return

    const link = document.createElement('a')
    link.href = objectUrl
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-[#F3F5F8]"
      role="dialog"
      aria-modal="true"
      aria-label={`Reading ${title}`}
    >
      <header className="flex min-h-[64px] items-center justify-between gap-3 border-b border-[#E3E7EE] bg-white px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FD] text-[#2563EB]">
            <FileText size={18} />
          </div>

          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#1A2233]">
              {title}
            </h2>
            <p className="text-[11px] text-[#8A93A3]">
              {isPdf ? 'PDF document' : 'Word document'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={downloadDocument}
            disabled={!objectUrl}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#E3E7EE] bg-white px-3 text-xs font-semibold text-[#344054] hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <ArrowDownToLine size={15} />
            <span className="hidden sm:inline">Download</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close document reader"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#667085] hover:bg-[#F1F4F9] hover:text-[#1A2233]"
          >
            <X size={19} />
          </button>
        </div>
      </header>

      <main
        ref={readerScrollRef}
        className="relative min-h-0 min-w-0 flex-1 overflow-auto"
      >
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#F3F5F8]">
            <div className="flex items-center gap-3 text-sm text-[#667085]">
              <LoaderCircle
                size={20}
                className="animate-spin text-[#2563EB]"
              />
              Preparing your document...
            </div>
          </div>
        )}

        {error ? (
          <div className="flex min-h-full flex-col items-center justify-center px-6 text-center">
            <FileText size={32} className="text-[#98A2B3]" />
            <p className="mt-3 text-sm font-semibold text-[#344054]">
              Unable to display this document
            </p>
            <p className="mt-1 max-w-md text-xs leading-5 text-[#667085]">
              {error}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              Close reader
            </button>
          </div>
        ) : isPdf ? (
          objectUrl && (
            <div
              ref={pdfContentRef}
              className="mx-auto w-full max-w-[1000px] px-2 py-5 sm:px-6 sm:py-6"
            >
              <Document
                file={objectUrl}
                onLoadSuccess={handlePdfLoad}
                onLoadError={(err) => {
                  console.error('PDF loading failed:', err)
                  setError('We could not read this PDF file.')
                }}
                loading={null}
                error="Unable to load this PDF."
                className="flex flex-col items-center gap-5 sm:gap-6"
              >
                {Array.from({ length: pageCount }, (_, index) => {
                  const page = index + 1

                  return (
                    <div
                      key={page}
                      data-reader-page={page}
                      className="overflow-hidden rounded-sm bg-white shadow-[0_2px_14px_rgba(16,24,40,0.12)]"
                    >
                      <Page
                        pageNumber={page}
                        width={pageWidth}
                        renderTextLayer
                        renderAnnotationLayer
                      />
                    </div>
                  )
                })}
              </Document>
            </div>
          )
        ) : (
          <div className="mx-auto max-w-[1000px] px-2 py-5 sm:px-6 sm:py-6">
            <div
              ref={docxContainerRef}
              className="docx-reader min-h-[500px]"
            />
          </div>
        )}
      </main>

      {!loading && !error && (isPdf ? pageCount > 0 : !!objectUrl) && (
        <footer className="z-20 shrink-0 border-t border-[#E3E7EE] bg-white px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-6">
          <div className="mx-auto mb-3 max-w-[520px]">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <span className="text-[#8A93A3]">
                {isPdf ? 'Reading progress' : 'Document progress'}
              </span>
              <span className="font-semibold text-[#475467]">
                {isPdf
                  ? `${Math.round((currentPage / pageCount) * 100)}%`
                  : `${docxProgress}%`}
              </span>
            </div>

            <div
              className="h-1 w-full overflow-hidden rounded-full bg-[#E9EDF4]"
              role="progressbar"
              aria-valuenow={isPdf ? currentPage : docxProgress}
              aria-valuemin={isPdf ? 1 : 0}
              aria-valuemax={isPdf ? pageCount : 100}
            >
              <div
                className="h-full rounded-full bg-[#2563EB] transition-all duration-200"
                style={{
                  width: `${
                    isPdf
                      ? (currentPage / pageCount) * 100
                      : docxProgress
                  }%`,
                }}
              />
            </div>
          </div>

          {isPdf ? (
            <div className="mx-auto flex max-w-[520px] items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-[#E3E7EE] px-3 text-xs font-semibold text-[#344054] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40 sm:px-4"
              >
                <ChevronLeft size={16} />
                <span>Previous</span>
              </button>

              <div className="flex min-w-0 items-center gap-2">
                <label
                  htmlFor="study-reader-page"
                  className="hidden text-xs text-[#667085] sm:inline"
                >
                  Page
                </label>

                <select
                  id="study-reader-page"
                  value={currentPage}
                  onChange={(event) =>
                    goToPage(Number(event.target.value))
                  }
                  className="h-10 max-w-[90px] rounded-lg border border-[#E3E7EE] bg-white px-2 text-center text-sm font-semibold text-[#1A2233] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10"
                  aria-label="Jump to page"
                >
                  {Array.from({ length: pageCount }, (_, index) => (
                    <option key={index + 1} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
                </select>

                <span className="whitespace-nowrap text-xs text-[#667085]">
                  of {pageCount}
                </span>
              </div>

              <button
                type="button"
                onClick={() => goToPage(currentPage + 1)}
                disabled={currentPage >= pageCount}
                className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-[#E3E7EE] px-3 text-xs font-semibold text-[#344054] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40 sm:px-4"
              >
                <span>Next</span>
                <ChevronRight size={16} />
              </button>
            </div>
          ) : (
            <p className="text-center text-xs text-[#667085]">
              Continuous document · Scroll to read
            </p>
          )}
        </footer>
      )}

      <style>{`
        .docx-reader {
          width: 100%;
          min-width: 0;
        }

        .docx-reader .docx-wrapper {
          display: flex !important;
          flex-direction: column;
          align-items: center;
          width: 100% !important;
          background: transparent !important;
          padding: 0 !important;
        }

        .docx-reader .docx-preview {
          box-sizing: border-box !important;
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
          height: auto !important;
          min-height: 0 !important;
          margin: 0 auto 20px !important;
          padding: clamp(20px, 5vw, 64px) !important;
          overflow-wrap: anywhere;
          box-shadow: 0 2px 14px rgba(16, 24, 40, 0.10);
        }

        .docx-reader .docx-preview * {
          max-width: 100%;
        }

        .react-pdf__Document {
          width: 100%;
        }

        .react-pdf__Page {
          background: white;
          max-width: 100%;
        }

        .react-pdf__Page canvas {
          display: block;
          max-width: 100%;
          height: auto !important;
        }

        @media (max-width: 640px) {
          .docx-reader .docx-preview {
            padding: 20px !important;
            margin-bottom: 14px !important;
          }
        }
      `}</style>
    </div>
  )
}