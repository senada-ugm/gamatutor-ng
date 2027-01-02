import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, Award, FileText, ShieldCheck, Volume2 } from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import type {
  CardsPage,
  CompletionPage,
  ContentPage,
  CourseDefinition,
  DividerPage,
  HeroPage,
  HotspotPage,
  ImageGradingPage,
  MatchPage,
  SlidePage,
  TestPage,
} from "@/lib/content/course-types"
import { GradingSummary } from "./grading-summary"
import { AudioNarrationBar } from "./audio-narration-bar"
import { CourseReviewsSection } from "@/components/composed/courses/course-reviews-section"
import { TranscriptViewer } from "./transcript-viewer"
import { EyeAnatomyViewer } from "./eye-anatomy-viewer"
import { SequentialHotspotViewer } from "./sequential-hotspot-viewer"
import { AnimatedRevealList } from "./animated-reveal-list"
import { MatchingPairGame } from "./matching-pair-game"
import { ClinicalFundusGrading } from "./clinical-fundus-grading"
import { ClinicalQuizRunner } from "./clinical-quiz-runner"
import { ReferenceBoxes } from "./_atoms/reference-boxes"
import { apiGet } from "@/lib/api"
import type {
  ContractQuizAttempt,
  ContractSlideDeckProgress,
  ContractSlideDeckProgressUpsert,
} from "@workspace/contracts/domain"

import { useSlideTelemetry } from "@/lib/use-slide-telemetry"
import { usePlayerDeck } from "@/components/composed/player/player-deck-context"
import { DriveLogo } from "@/components/composed/_shared/drive-logo"

interface InteractiveSlideViewerProps {
  course: CourseDefinition
  initialSlideIndex?: number
  initialProgress?: ContractSlideDeckProgress | null
  onPersistProgress?: (payload: ContractSlideDeckProgressUpsert) => void
  onSlideChange?: (index: number, page: SlidePage) => void
  onCompleteModule?: (moduleId: string) => void
  onClaimCertificate?: () => void
  /** Server-side quizzes backing the Post Test (graded, PLANS 4.3) and
   *  the Pre Test (recorded only) — attempts go through the quiz engine. */
  postTestQuizId?: string
  preTestQuizId?: string
  /** The LMS course id (crs_…). `course.id` is the deck's own id
   *  ("drive-retinopati"), which the API's course routes don't know. */
  courseId?: string
  className?: string
}

export function InteractiveSlideViewer({
  course,
  initialSlideIndex = 0,
  initialProgress,
  onPersistProgress,
  onSlideChange,
  onCompleteModule,
  onClaimCertificate,
  postTestQuizId,
  preTestQuizId,
  courseId,
  className = "",
}: InteractiveSlideViewerProps) {
  // Flatten all pages across all modules into a linear slide sequence
  // (placeholder modules have no pages, so the walk skips them).
  const allSlides = course.modules.flatMap((m) =>
    m.pages.map((p) => ({
      page: p,
      moduleId: m.id,
      moduleLabel: m.label,
      moduleGroup: m.group,
    }))
  )
  // Resolve the saved slide by ID first so inserting/reordering slides in
  // a content deploy doesn't jump a learner to the wrong page; fall back
  // to the clamped index when the ID no longer exists.
  const resolvedInitialSlideIndex = (() => {
    if (allSlides.length === 0) return 0
    if (initialProgress?.lastSlideId) {
      const byId = allSlides.findIndex((s) => s.page.id === initialProgress.lastSlideId)
      if (byId >= 0) return byId
    }
    if (typeof initialProgress?.lastSlideIndex === "number" && initialProgress.lastSlideIndex > 0) {
      return Math.min(initialProgress.lastSlideIndex, allSlides.length - 1)
    }
    return Math.min(Math.max(0, initialSlideIndex), allSlides.length - 1)
  })()

  // Pre Test and Post Test share one question set (DRIVE rule), carried
  // by the post test page; any test page without its own uses it.
  const postTestPage = allSlides.map((s) => s.page).find((p): p is TestPage => p.type === "test" && p.mode === "post")
  const [postTestPassedNow, setPostTestPassed] = useState(false)
  // A pass from an earlier session counts too: the certificate button
  // must survive a reload (the server gates the claim on the same rows).
  const postTestAttempts = useQuery({
    queryKey: ["quiz-attempts", postTestQuizId],
    queryFn: () => apiGet<ContractQuizAttempt[]>(`/quizzes/${postTestQuizId}/attempts?pageSize=100`),
    enabled: postTestQuizId != null,
  })
  const postTestPassed = postTestPassedNow || (postTestAttempts.data ?? []).some((a) => a.passed === true)
  const [gradingAnswers, setGradingAnswers] = useGradingAnswers(course.id, initialProgress?.gradingAnswers)

  const [currentIndex, setCurrentIndex] = useState<number>(resolvedInitialSlideIndex)
  const [currentPlaybackTime, setCurrentPlaybackTime] = useState<number>(0)
  const currentItem = allSlides[currentIndex] || allSlides[0]
  const totalSlides = allSlides.length
  const deck = usePlayerDeck()

  // Hydrate sidebar furthest-unlocked step from server progress once on mount.
  const didHydrateFurthest = useRef(false)
  useEffect(() => {
    if (!deck || !initialProgress || didHydrateFurthest.current) return
    didHydrateFurthest.current = true
    let targetIdx = initialProgress.furthestModuleIdx ?? 0
    if (initialProgress.furthestModuleId) {
      const byId = course.modules.findIndex((m) => m.id === initialProgress.furthestModuleId)
      if (byId >= 0) targetIdx = Math.max(targetIdx, byId)
    }
    const resumedModIdx = currentItem ? course.modules.findIndex((m) => m.id === currentItem.moduleId) : -1
    deck.hydrateFurthest(Math.max(targetIdx, resumedModIdx))
  }, [deck, initialProgress, course.modules, currentItem])

  // Debounced server persistence so slide progress and Modul 4 grading
  // answers survive tab closes, device switches, and domain changes.
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestPersistRef = useRef<ContractSlideDeckProgressUpsert | null>(null)
  const onPersistRef = useRef(onPersistProgress)
  onPersistRef.current = onPersistProgress

  const furthestIdxRef = useRef<number>(
    Math.max(
      initialProgress?.furthestModuleIdx ?? 0,
      currentItem ? course.modules.findIndex((m) => m.id === currentItem.moduleId) : 0
    )
  )

  function queuePersist(nextIndex: number, nextAnswers?: Record<string, string>, immediate = false) {
    if (!onPersistRef.current) return
    const item = allSlides[nextIndex]
    if (!item) return
    const modIdx = course.modules.findIndex((m) => m.id === item.moduleId)
    if (modIdx > furthestIdxRef.current) furthestIdxRef.current = modIdx
    const furthestMod = course.modules[furthestIdxRef.current]
    const payload: ContractSlideDeckProgressUpsert = {
      furthestModuleId: furthestMod?.id,
      furthestModuleIdx: Math.max(0, furthestIdxRef.current),
      lastModuleId: item.moduleId,
      lastSlideId: item.page.id,
      lastSlideIndex: nextIndex,
      ...(nextAnswers !== undefined ? { gradingAnswers: nextAnswers } : {}),
    }
    latestPersistRef.current = payload
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    if (immediate) {
      latestPersistRef.current = null
      onPersistRef.current(payload)
    } else {
      persistTimerRef.current = setTimeout(() => {
        const pending = latestPersistRef.current
        latestPersistRef.current = null
        persistTimerRef.current = null
        if (pending) onPersistRef.current?.(pending)
      }, 400)
    }
  }

  useEffect(() => {
    return () => {
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current)
        persistTimerRef.current = null
      }
      if (latestPersistRef.current) {
        onPersistRef.current?.(latestPersistRef.current)
        latestPersistRef.current = null
      }
    }
  }, [])

  function handleGradingAnswersChange(next: Record<string, string>) {
    setGradingAnswers(next)
    queuePersist(currentIndex, next, true)
  }

  // Report slide landings to the steps sidebar, and honor its jump
  // requests (gamatutor-ng sidebar model — see player-deck-context).
  const currentModuleId = currentItem?.moduleId
  const currentModuleIdx = currentModuleId ? course.modules.findIndex((m) => m.id === currentModuleId) : -1
  useEffect(() => {
    if (deck && currentModuleId && currentModuleIdx >= 0) {
      deck.onSlideChange(currentModuleId, currentModuleIdx)
    }
  }, [deck, currentModuleId, currentModuleIdx])

  const lastJumpNonce = useRef<number>(0)
  const jump = deck?.jump ?? null
  const jumpNonce = jump?.nonce ?? 0
  useEffect(() => {
    if (!jump || jump.nonce === lastJumpNonce.current) return
    lastJumpNonce.current = jump.nonce
    const target = allSlides.findIndex((s) => s.moduleId === jump.moduleId)
    if (target >= 0) {
      setMaxReachedIndex((m) => Math.max(m, target))
      setCurrentIndex(target)
      setCurrentPlaybackTime(0)
      onSlideChange?.(target, allSlides[target].page)
      queuePersist(target)
    }
    // jumpNonce is the retrigger; allSlides/onSlideChange are stable per
    // course render.
  }, [jumpNonce])

  // Fetch the next slide's narration ahead of time, so it starts the moment
  // the learner moves on instead of after a network round trip.
  const nextAudio = allSlides[currentIndex + 1]?.page.audio
  useEffect(() => {
    if (!nextAudio) return
    const preload = new Audio()
    preload.preload = "auto"
    preload.src = nextAudio
  }, [nextAudio])

  useSlideTelemetry({
    courseId: course.id,
    moduleId: currentItem?.moduleId || "",
    slideId: currentItem?.page.id || "",
  })

  // The arrow may not skip an exercise (Review 4): a test, matching
  // exercise or grading case opens the arrow only once it is done. A slide
  // the learner has already passed stays open, so going back never traps
  // them behind an exercise they finished earlier.
  const [maxReachedIndex, setMaxReachedIndex] = useState<number>(resolvedInitialSlideIndex)
  const [finishedTests, setFinishedTests] = useState<Set<string>>(() => new Set())
  const nextLocked = (() => {
    if (!currentItem || currentIndex < maxReachedIndex) return false
    const p = currentItem.page
    // The Post Test leads to the certificate page, so only a pass opens it.
    if (p.type === "test") return p.mode === "post" ? !postTestPassed : !finishedTests.has(p.id)
    if (p.type === "match") return true
    if (p.type === "image-grading") return !gradingAnswers[p.id]
    return false
  })()

  function goToSlide(index: number) {
    if (index >= 0 && index < totalSlides) {
      setMaxReachedIndex((m) => Math.max(m, index))
      setCurrentIndex(index)
      setCurrentPlaybackTime(0)
      onSlideChange?.(index, allSlides[index].page)
      queuePersist(index)
    }
  }

  function handleNext() {
    if (currentIndex < totalSlides - 1) {
      goToSlide(currentIndex + 1)
    } else {
      onCompleteModule?.(currentItem.moduleId)
    }
  }

  function handlePrev() {
    if (currentIndex > 0) {
      goToSlide(currentIndex - 1)
    }
  }

  if (!currentItem) {
    return <div className="p-8 text-center text-muted-foreground">No slides available.</div>
  }

  const { page, moduleLabel, moduleGroup } = currentItem

  const isHero = page.type === "hero"

  return (
    <div
      className={`flex w-full flex-1 flex-col overflow-hidden rounded-[4px] border border-[#e2e6ea] bg-white shadow-[0_2px_14px_rgba(20,40,60,0.08)] transition-all duration-300 dark:border-border dark:bg-card ${className}`}
      style={{ minHeight: "calc(100vh - 52px)" }}
    >
      {/* Top Global Progress Bar (gamatutor-ng card-top-progress: teal fill) */}
      <div className="h-1 w-full shrink-0 bg-[#e2e6ea] dark:bg-muted/60">
        <div
          className="h-full bg-[#5bb4b2] transition-all duration-300 ease-out"
          style={{ width: `${Math.round(((currentIndex + 1) / totalSlides) * 100)}%` }}
        />
      </div>

      {/* Top Header Chrome (gamatutor-ng card-header) - Hero doesn't have card header */}
      {!isHero && (
        <div className="flex shrink-0 items-center justify-between border-b bg-card/80 px-6 py-3 backdrop-blur-xs">
          <div className="flex items-center gap-3 truncate">
            {/* "(Modul 1) BAB 1 – Diabetes Mellitus": the step's group as the
                badge, the step itself beside it. Ungrouped steps (Pre Test,
                Post Test) are their own badge. */}
            <Badge
              variant="outline"
              className="shrink-0 border-primary/25 bg-primary/10 font-mono text-xs font-bold text-primary"
            >
              {moduleGroup ?? moduleLabel}
            </Badge>
            {moduleGroup ? (
              <span className="truncate text-xs font-semibold text-foreground/80">{moduleLabel}</span>
            ) : null}
          </div>

          <DriveLogo className="hidden sm:inline-flex" logoClassName="h-6" />
        </div>
      )}

      {/* Main Slide Content Stage - Clamped Viewport with Scroll when needed */}
      <div
        className={
          isHero ? "flex-1 overflow-hidden p-0" : "mx-auto w-full max-w-6xl flex-1 space-y-6 overflow-y-auto p-6 md:p-8"
        }
      >
        {page.type === "hero" && <HeroSlide page={page} onStart={handleNext} />}
        {page.type === "divider" && <DividerSlide page={page} onProceed={handleNext} />}
        {/* Keyed by page: consecutive content slides must not share a reveal
            list's state, and each one replays its entrance animation. */}
        {page.type === "content" && <ContentSlide key={page.id} page={page} currentTime={currentPlaybackTime} />}
        {page.type === "cards" && <CardsSlide key={page.id} page={page} />}
        {page.type === "hotspot" && <HotspotSlide key={page.id} page={page} />}
        {page.type === "match" && <MatchSlide key={page.id} page={page} onDone={handleNext} />}
        {/* Keyed by page so the previous case's selection never carries over. */}
        {page.type === "image-grading" && (
          <ClinicalFundusGrading
            key={page.id}
            page={page}
            savedAnswer={gradingAnswers[page.id]}
            onAnswer={(option) => handleGradingAnswersChange({ ...gradingAnswers, [page.id]: option })}
            onNext={handleNext}
          />
        )}
        {page.type === "grading-summary" &&
          (() => {
            const cases = allSlides
              .map((s) => s.page)
              .filter(
                (p): p is ImageGradingPage =>
                  p.type === "image-grading" && p.feedback === "summary" && p.level === page.level
              )
            return (
              <GradingSummary
                key={page.id}
                page={page}
                cases={cases}
                answers={gradingAnswers}
                onNext={handleNext}
                onRetake={() => {
                  const next = { ...gradingAnswers }
                  for (const c of cases) delete next[c.id]
                  handleGradingAnswersChange(next)
                  const first = allSlides.findIndex((s) => s.page.id === cases[0]?.id)
                  if (first !== -1) goToSlide(first)
                }}
              />
            )
          })()}
        {page.type === "test" && (
          <ClinicalQuizRunner
            key={page.id}
            mode={page.mode}
            title={page.title}
            intro={page.intro}
            questions={page.questions ?? postTestPage?.questions ?? []}
            passingScore={course.passingScore}
            quizId={page.mode === "post" ? postTestQuizId : page.mode === "pre" ? preTestQuizId : undefined}
            onContinue={handleNext}
            onRestudy={
              page.mode === "post"
                ? () => {
                    // Back to the first module's opening slide.
                    const firstModule = allSlides.findIndex((s) => s.moduleGroup != null)
                    if (firstModule !== -1) goToSlide(firstModule)
                  }
                : undefined
            }
            onComplete={(_score, passed) => {
              setFinishedTests((s) => new Set(s).add(page.id))
              if (page.mode === "post" && passed) {
                setPostTestPassed(true)
                onCompleteModule?.(currentItem.moduleId)
              }
            }}
          />
        )}
        {page.type === "completion" && (
          <div className="space-y-6">
            <CompletionSlide
              page={page}
              body={course.completion?.body}
              postTestPassed={postTestPassed}
              onClaimCertificate={onClaimCertificate}
            />
            {courseId && <CourseReviewsSection courseId={courseId} compact />}
          </div>
        )}
      </div>

      {/* Slide navigation, right under the transcript and above the voice-over
          bar (Review 4), so the learner finds the arrow without scrolling to
          the bottom of the page. Hero has its own start button. */}
      {!isHero && (
        <div className="flex shrink-0 items-center justify-between border-t bg-card/90 px-6 py-2.5 backdrop-blur-xs">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {"audio" in page && page.audio ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-primary/30 bg-primary/5 text-[11px] font-medium text-primary"
              >
                <Volume2 className="size-3" />
                <span>Narasi Suara Tersedia</span>
              </Badge>
            ) : "transcript" in page && page.transcript ? (
              <Badge variant="outline" className="gap-1.5 border-muted text-[11px] font-normal text-muted-foreground">
                <FileText className="size-3" />
                <span>Transkrip Narasi Tersedia</span>
              </Badge>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            <Button
              size="icon-sm"
              variant="outline"
              disabled={currentIndex === 0}
              onClick={handlePrev}
              aria-label="Halaman sebelumnya"
              className="size-8 rounded-full"
            >
              <ArrowLeft className="size-4" />
            </Button>
            <span className="font-mono text-xs font-bold whitespace-nowrap text-[#173a5e] dark:text-foreground">
              {currentIndex + 1} / {totalSlides}
            </span>
            <Button
              size="icon-sm"
              disabled={currentIndex === totalSlides - 1 || nextLocked}
              onClick={handleNext}
              aria-label="Halaman berikutnya"
              title={nextLocked ? "Selesaikan dulu soal atau latihan di halaman ini" : undefined}
              className="size-8 rounded-full"
            >
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Persistent Audio Narration Bar on Content & Cards with Voiceover Audio.
          Not on a video page: the video has its own sound, and the bar's
          browser-speech fallback would read the transcript over it. */}
      {!isHero &&
        !(page.type === "content" && page.video) &&
        (("audio" in page && page.audio) || ("transcript" in page && page.transcript)) && (
          <div className="shrink-0 border-t bg-card/80 p-3">
            <AudioNarrationBar
              key={page.id}
              autoPlay={true}
              audioUrl={"audio" in page && page.audio ? page.audio : undefined}
              transcript={"transcript" in page && page.transcript ? page.transcript : undefined}
              onTimeUpdate={setCurrentPlaybackTime}
            />
          </div>
        )}

      {/* Daftar Referensi + Daftar Singkatan, under the player */}
      {!isHero && (page.references?.length || page.abbreviations?.length) ? (
        <div className="shrink-0 border-t bg-card/80 px-3 py-2.5">
          <ReferenceBoxes references={page.references} abbreviations={page.abbreviations} />
        </div>
      ) : null}
    </div>
  )
}

function HeroSlide({ page, onStart }: { page: HeroPage; onStart: () => void }) {
  return (
    <div className="relative flex h-full min-h-[520px] w-full flex-1 overflow-hidden bg-[#173a5e] text-white">
      {/* Background SVG Illustration matching gamatutor-ng hero-illustration.svg */}
      <img
        className="pointer-events-none absolute inset-0 size-full object-cover"
        src="/content/drive-retinopati/assets/hero-illustration.svg"
        alt=""
      />
      {/* Dark gradient overlay matching gamatutor-ng .hero::after */}
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background: "linear-gradient(100deg, rgba(15,35,55,.88) 0%, rgba(15,35,55,.55) 42%, rgba(15,35,55,.15) 68%)",
        }}
      />
      {/* Hero content aligned bottom-left matching gamatutor-ng .hero-content */}
      <div className="relative z-20 flex size-full flex-col justify-end p-10 md:p-12">
        {page.kicker && (
          <div className="mb-2 text-[22px] font-extrabold tracking-[0.12em] text-white uppercase">{page.kicker}</div>
        )}
        <h1 className="mb-2 max-w-[560px] text-[28px] leading-tight font-bold tracking-tight text-white">
          {page.title}
        </h1>
        {page.body && <p className="mb-6 max-w-[480px] text-sm leading-relaxed text-white/90">{page.body}</p>}
        <div>
          <button
            type="button"
            onClick={onStart}
            className="cursor-pointer bg-[#132d47] px-8 py-3.5 text-sm font-bold tracking-wider text-white transition-colors hover:bg-[#173a5e]"
            style={{ clipPath: "polygon(6% 0, 100% 0, 94% 100%, 0% 100%)" }}
          >
            MULAI &rarr;
          </button>
        </div>
      </div>
    </div>
  )
}

function DividerSlide({ page }: { page: DividerPage; onProceed: () => void }) {
  return (
    <div
      className="flex min-h-[380px] flex-1 flex-col items-center justify-center p-10 text-center text-white"
      style={{
        background: "linear-gradient(120deg, #132d47, #173a5e 55%, #2d77c2)",
      }}
    >
      {page.kicker && (
        <div className="mb-2.5 text-[13px] font-bold tracking-[0.15em] text-white/80 uppercase">{page.kicker}</div>
      )}
      <div className="max-w-[600px] text-[30px] leading-tight font-extrabold tracking-tight text-white">
        {page.title || ""}
      </div>
      {page.body && <p className="mt-4 max-w-[560px] text-sm leading-relaxed text-white/85">{page.body}</p>}
    </div>
  )
}

function ContentSlide({ page, currentTime }: { page: ContentPage; currentTime?: number }) {
  return (
    <div className="animate-in space-y-6 fade-in">
      <div className="space-y-1.5">
        {page.kicker && (
          <Badge
            variant="outline"
            className="border-primary/20 bg-primary/5 font-mono text-xs font-bold text-primary uppercase"
          >
            {page.kicker}
          </Badge>
        )}
        {page.title && <h2 className="text-2xl font-bold tracking-tight text-foreground">{page.title}</h2>}
        <div className="h-0.5 w-full bg-gradient-to-r from-primary via-primary/40 to-transparent" />
      </div>

      {page.imageLayout === "side" ? (
        <div className="grid items-start gap-6 lg:grid-cols-5">
          {page.body && (
            <div className="rounded-lg border-l-4 border-[#173a5e] bg-muted/40 p-4 text-sm leading-relaxed whitespace-pre-line text-foreground/90 lg:col-span-2">
              {page.body}
            </div>
          )}
          <div className={page.body ? "lg:col-span-3" : "lg:col-span-5"}>
            <SlideMedia page={page} />
          </div>
        </div>
      ) : (
        page.body && (
          <div className="space-y-2 text-sm leading-relaxed whitespace-pre-line text-foreground/90">{page.body}</div>
        )
      )}

      {page.table && (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full border-collapse text-left text-sm">
              {/* A toned table follows the source slide's palette (Reviu 3):
                  black header, cream to khaki rows, gridded cells. */}
              <thead className={page.table.rowTones ? "bg-[#111111] text-white" : "bg-[#173a5e] text-white"}>
                <tr>
                  {page.table.head.map((h, i) => (
                    <th
                      key={i}
                      className={`px-4 py-2.5 font-semibold ${page.table?.rowTones && i > 0 ? "text-center" : ""}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.table.rows.map((row, r) => {
                  const tone = page.table?.rowTones?.[r]
                  const toned = tone !== undefined
                  return (
                    <tr key={r} className={`border-t ${toned ? `${TABLE_TONES[tone]} text-[#1f1f1f]` : ""}`}>
                      {row.map((cell, c) => {
                        const spanned = typeof cell !== "string"
                        return (
                          <td
                            key={c}
                            rowSpan={spanned ? cell.rowSpan : undefined}
                            className={`px-4 py-2.5 leading-relaxed ${toned ? "border border-[#8a8466]/50" : ""} ${
                              spanned
                                ? `text-center align-middle font-semibold ${toned ? TABLE_TONES[TABLE_TONES.length - 1] : "border-l text-foreground"}`
                                : c === 0
                                  ? `align-top font-semibold ${toned ? "" : "bg-primary/5 text-foreground"}`
                                  : `align-top ${toned ? "text-center" : "text-foreground/90"}`
                            }`}
                          >
                            {spanned ? cell.text : cell}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {page.table.caption && <p className="text-xs text-muted-foreground italic">{page.table.caption}</p>}
        </div>
      )}

      {/* Slide 7 Auto-Reveal 2-Column List with Audio Cue Sync (Reviews #5 & #6) */}
      {page.reveal_steps && page.reveal_steps.length > 0 && (
        <AnimatedRevealList steps={page.reveal_steps} currentTime={currentTime} columns={page.revealColumns} />
      )}

      {page.imageLayout !== "side" && <SlideMedia page={page} />}

      {/* Transcript collapsible viewer (Review #1) */}
      {page.transcript && <TranscriptViewer transcript={page.transcript} />}
    </div>
  )
}

/** Row shades for `table.rowTones`, the source slide's cream-to-khaki
 *  palette, lightest (observation) to darkest (referral); the last one is
 *  the merged cell beside the referral rows. Text on them is always dark,
 *  dark mode included. */
const TABLE_TONES = ["bg-[#eeebe3]", "bg-[#dedac6]", "bg-[#c9c1a0]", "bg-[#ada16e]"]

/** A content page's image or labelled photo set. imageLayout "below" (v4.3)
 *  keeps a single image at reading width instead of the full-width default. */
function SlideMedia({ page }: { page: ContentPage }) {
  const caption = page.imageCaption && (
    <p className="text-center text-xs text-muted-foreground italic">{page.imageCaption}</p>
  )

  if (page.video) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-2">
        <div className="overflow-hidden rounded-xl border bg-black shadow-inner">
          <video
            src={page.video.src}
            poster={page.video.poster}
            controls
            playsInline
            preload="metadata"
            className="aspect-video h-auto w-full"
          />
        </div>
        {caption}
      </div>
    )
  }

  if (page.figures?.length) {
    const count = page.figures.length
    const columns = count === 2 ? "grid-cols-2" : count === 1 ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3"
    return (
      <div className="space-y-3">
        <div className={`grid gap-4 ${columns}`}>
          {page.figures.map((figure) => (
            <figure key={figure.image} className="space-y-2">
              <img
                src={figure.image}
                alt={figure.caption || page.title || ""}
                className="mx-auto h-auto max-h-[360px] w-full object-contain"
              />
              {figure.caption && (
                <figcaption className="text-center text-xs font-semibold text-foreground/85">
                  {figure.caption}
                </figcaption>
              )}
            </figure>
          ))}
        </div>
        {caption}
      </div>
    )
  }

  if (!page.image) return null
  return (
    <div className={page.imageLayout === "below" ? "mx-auto w-full max-w-xl space-y-2" : "space-y-2"}>
      <div
        className={
          page.imageLayout === "side" ? "overflow-hidden" : "overflow-hidden rounded-xl border bg-black/5 shadow-inner"
        }
      >
        <img src={page.image} alt={page.title || ""} className="h-auto max-h-[420px] w-full object-contain" />
      </div>
      {caption}
    </div>
  )
}

function CardsSlide({ page }: { page: CardsPage }) {
  const colClass =
    page.columns === 3
      ? "grid-cols-1 md:grid-cols-3"
      : page.columns === 4
        ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
        : "grid-cols-1 sm:grid-cols-2"

  return (
    <div className="animate-in space-y-6 fade-in">
      <div className="space-y-1.5">
        {page.kicker && (
          <Badge variant="outline" className="border-primary/20 bg-primary/5 font-mono text-xs text-primary uppercase">
            {page.kicker}
          </Badge>
        )}
        {page.title && <h2 className="text-2xl font-bold tracking-tight text-foreground">{page.title}</h2>}
        <div className="h-0.5 w-full bg-gradient-to-r from-primary via-primary/40 to-transparent" />
        {page.intro && <p className="pt-1 text-sm text-muted-foreground">{page.intro}</p>}
      </div>

      <div className={`grid gap-4 ${colClass}`}>
        {page.cards.map((c, idx) => (
          <div
            key={idx}
            className={`flex flex-col justify-between rounded-xl border p-5 shadow-xs transition-all hover:shadow-sm ${
              c.dark ? "border-slate-800 bg-slate-900 text-white" : "border-border bg-card text-card-foreground"
            }`}
          >
            {c.image && (
              <img src={c.image} alt={c.title || ""} className="mb-3 h-32 w-full rounded-lg object-contain" />
            )}
            {c.big && (
              <span
                className={`text-2xl font-extrabold tracking-tight sm:text-3xl ${c.dark ? "text-white" : "text-primary"}`}
              >
                {c.big}
              </span>
            )}
            {c.title && <h4 className="mt-1 text-sm font-semibold">{c.title}</h4>}
            <p
              className={`mt-2 text-xs leading-relaxed whitespace-pre-line ${c.dark ? "text-slate-300" : "text-muted-foreground"}`}
            >
              {c.body}
            </p>
          </div>
        ))}
      </div>

      {page.trailingImage && (
        <div className="space-y-2 pt-2">
          <div className="overflow-hidden rounded-xl border bg-black/5 shadow-inner">
            <img src={page.trailingImage} alt="" className="h-auto max-h-[350px] w-full object-contain" />
          </div>
          {page.trailingCaption && (
            <p className="text-center text-xs text-muted-foreground italic">{page.trailingCaption}</p>
          )}
        </div>
      )}

      {/* The slide's closing note ("Catatan: pasien disarankan tidak
          menyetir…"); it was typed and authored but never rendered. */}
      {page.trailingNote && (
        <div className="rounded-lg border-l-4 border-[#173a5e] bg-muted/40 px-4 py-3 text-sm leading-relaxed text-foreground/90 italic">
          {page.trailingNote}
        </div>
      )}

      {page.transcript && <TranscriptViewer transcript={page.transcript} />}
    </div>
  )
}

function HotspotSlide({ page }: { page: HotspotPage }) {
  // If it's modul2-p5 (pathophysiology), render SequentialHotspotViewer (Review #4).
  // No auto-advance on the last step: it would cut that step's narration off.
  if (page.id === "modul2-p5" || page.title.toLowerCase().includes("patofisiologi")) {
    return (
      <div className="space-y-6">
        <SequentialHotspotViewer page={page} />
        {page.transcript && <TranscriptViewer transcript={page.transcript} />}
      </div>
    )
  }

  // Otherwise render EyeAnatomyViewer (Review #2), with the slide's
  // transcript under it like every other narrated slide (Review 4).
  return (
    <div className="space-y-6">
      <EyeAnatomyViewer page={page} />
      {page.transcript && <TranscriptViewer transcript={page.transcript} />}
    </div>
  )
}

function MatchSlide({ page, onDone }: { page: MatchPage; onDone: () => void }) {
  return (
    <div className="animate-in space-y-4 fade-in">
      {page.kicker && (
        <Badge variant="outline" className="border-primary/20 bg-primary/5 font-mono text-xs text-primary uppercase">
          {page.kicker}
        </Badge>
      )}
      <MatchingPairGame
        pairs={page.pairs}
        title={page.title}
        intro={page.intro}
        leftTitle={page.leftTitle}
        rightTitle={page.rightTitle}
        onContinue={onDone}
      />
    </div>
  )
}

function CompletionSlide({
  page,
  body,
  postTestPassed,
  onClaimCertificate,
}: {
  page: CompletionPage
  body?: string
  postTestPassed: boolean
  onClaimCertificate?: () => void
}) {
  return (
    <div className="mx-auto max-w-2xl animate-in space-y-6 py-6 text-center fade-in">
      <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
        <Award className="size-8" />
      </div>
      <div className="space-y-2">
        <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{page.title}</h2>
        {body && <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>}
      </div>
      <div className="space-y-3 rounded-xl border bg-muted/20 p-5 text-left text-sm">
        <p className="font-semibold text-foreground">Sertifikat</p>
        <p className="text-muted-foreground">
          {postTestPassed
            ? "Selamat, Anda lulus Post Test. Klaim sertifikat Anda di bawah; nama pada sertifikat mengikuti nama akun Anda."
            : "Sertifikat dapat diklaim setelah Anda lulus Post Test (nilai minimal 80). Nama pada sertifikat mengikuti nama akun Anda."}
        </p>
        {/* Reviu 3: below the passing score the claim button stays hidden. */}
        {postTestPassed && onClaimCertificate && (
          <Button onClick={onClaimCertificate} className="gap-2 font-semibold">
            <ShieldCheck className="size-4" />
            Klaim Sertifikat
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * The learner's Modul 4 simulation answers (page id -> option), kept in this
 * browser per course so a reload or a detour through the sidebar doesn't
 * lose a half-finished level. Like a module Evaluasi they are scored locally
 * and never sent to the server; storage failures (private mode) just leave
 * them in memory.
 */
function toStringRecord(raw?: Record<string, unknown>): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") out[k] = v
  }
  return out
}

function useGradingAnswers(courseId: string, serverAnswers?: Record<string, unknown>) {
  const key = `lms.grading-answers.v1.${courseId}`
  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    let local: Record<string, string> = {}
    try {
      const raw = window.localStorage.getItem(key)
      local = raw ? toStringRecord(JSON.parse(raw) as Record<string, unknown>) : {}
    } catch {
      local = {}
    }
    // Server answers win on conflict, while preserving any legacy browser
    // answers not yet uploaded to the server.
    return { ...local, ...toStringRecord(serverAnswers) }
  })
  function update(next: Record<string, string>) {
    setAnswers(next)
    try {
      window.localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Storage unavailable: server state remains the durable store.
    }
  }
  return [answers, update] as const
}
