/**
 * The DRIVE deck's server-side tests, shared by seed.ts (first build) and
 * sync-drive-deck.ts (every deploy). Since the 29 Okt 2026 restructure the
 * deck carries one question set on its Post Test page (`type: "test"`,
 * `mode: "post"`); the Pre Test asks the same questions (DRIVE rule), so
 * both server quizzes are built from that page:
 * - post test → slide_decks.post_test_quiz_id: decides graduation and the
 *   certificate (POST_TEST_RULES: passing score 80, the first attempt
 *   plus at most 3 remedials — Reviu 3, Des 2026);
 * - pre test → slide_decks.pre_test_quiz_id: recorded for the pre/post
 *   comparison only. Its passing score is 0 and nothing reads its result
 *   for graduation (certificates.service only looks at the post test).
 */
import { and, eq } from "drizzle-orm"
import { db } from "./index.js"
import { quizQuestions, quizzes, slideDecks } from "./app-schema.js"
import { createQuestion, createQuiz } from "../modules/quizzes/services/quizzes.service.js"

/** The DRIVE team's post-test rules (Reviu 3): "maksimal remidial 3 kali"
 *  = the first attempt plus 3 remedials; the certificate needs 80. */
export const POST_TEST_RULES = {
  passingScore: 80,
  maxAttempts: 4,
  description:
    "Post Test di akhir pelatihan; menentukan kelulusan dan sertifikat. Nilai minimal 80; dapat dikerjakan 1 kali ditambah maksimal 3 kali remidial. Soalnya sama dengan Pre Test.",
}

interface DeckQuestion {
  question: string
  options: Array<{ letter: string; text: string }>
  correct: string
  explanation?: string
}

/** The Post Test page's questions; the pre-restructure deck kept them as
 *  one `quiz` page each in the `evaluasi` module. */
export function deckTestQuestions(manifest: Record<string, unknown>): DeckQuestion[] {
  const modules = (manifest.modules as Array<{ id: string; pages: Array<Record<string, unknown>> }>) ?? []
  const pages = modules.flatMap((m) => m.pages ?? [])
  const post = pages.find((p) => p.type === "test" && p.mode === "post")
  if (post) return (post.questions as DeckQuestion[]) ?? []
  return (modules.find((m) => m.id === "evaluasi")?.pages ?? []).filter(
    (p) => p.type === "quiz"
  ) as unknown as DeckQuestion[]
}

async function buildQuiz(
  courseId: string,
  questions: DeckQuestion[],
  meta: { title: string; description: string; passingScore: number; maxAttempts: number; showCorrectAnswers: boolean }
): Promise<string> {
  const quiz = await createQuiz(courseId, {
    ...meta,
    timeLimit: 0,
    shuffleQuestions: false,
    shuffleOptions: false,
    showResults: true,
  })
  for (const [index, q] of questions.entries()) {
    const correctText = q.options.find((o) => o.letter === q.correct)?.text ?? ""
    await createQuestion(quiz.id, {
      question: q.question,
      questionType: "single_choice",
      options: q.options.map((o) => ({ text: o.text })),
      correctAnswers: [correctText],
      points: Math.round(100 / questions.length),
      explanation: q.explanation ?? undefined,
      displayOrder: index,
    })
  }
  return quiz.id
}

/** Creates whichever of the deck's two test quizzes is missing and links
 *  it. Idempotent: an existing link is never replaced, since past attempts
 *  were graded against that quiz. */
export async function ensureDriveTestQuizzes(
  courseId: string,
  manifest: Record<string, unknown>
): Promise<{ postTestQuizId: string | null; preTestQuizId: string | null }> {
  const [deck] = await db.select().from(slideDecks).where(eq(slideDecks.courseId, courseId)).limit(1)
  if (!deck) return { postTestQuizId: null, preTestQuizId: null }
  const questions = deckTestQuestions(manifest)
  let { postTestQuizId, preTestQuizId } = deck
  if (questions.length === 0) return { postTestQuizId, preTestQuizId }

  if (!postTestQuizId) {
    postTestQuizId = await buildQuiz(courseId, questions, {
      title: "Post Test — DRIVE",
      ...POST_TEST_RULES,
      showCorrectAnswers: true,
    })
    await db.update(slideDecks).set({ postTestQuizId }).where(eq(slideDecks.id, deck.id))
    console.log(`  → post-test quiz linked to DRIVE deck (${questions.length} questions, ${postTestQuizId})`)
  }
  if (!preTestQuizId) {
    preTestQuizId = await buildQuiz(courseId, questions, {
      title: "Pre Test — DRIVE",
      description:
        "Pre Test sebelum materi; tidak menentukan kelulusan. Soalnya sama dengan Post Test, untuk membandingkan nilai sebelum dan sesudah pelatihan.",
      passingScore: 0,
      maxAttempts: 0,
      // Same questions as the post test: keep the key hidden.
      showCorrectAnswers: false,
    })
    await db.update(slideDecks).set({ preTestQuizId }).where(eq(slideDecks.id, deck.id))
    console.log(`  → pre-test quiz linked to DRIVE deck (${questions.length} questions, ${preTestQuizId})`)
  }
  return { postTestQuizId, preTestQuizId }
}

/** Refreshes both quizzes' explanations from the deck in place. Questions,
 *  options and answer keys are left alone: past attempts were graded
 *  against them. Returns how many question rows were touched. */
export async function refreshDriveTestExplanations(
  quizIds: Array<string | null>,
  manifest: Record<string, unknown>
): Promise<number> {
  let updated = 0
  for (const quizId of quizIds) {
    if (!quizId) continue
    for (const q of deckTestQuestions(manifest)) {
      const rows = await db
        .update(quizQuestions)
        .set({ explanation: q.explanation ?? null })
        .where(and(eq(quizQuestions.quizId, quizId), eq(quizQuestions.question, q.question)))
        .returning({ id: quizQuestions.id })
      updated += rows.length
    }
  }
  return updated
}

/** Carries a reworded option into both quizzes (Review 4, Jan 2027:
 *  no. 9 and no. 10, option E). Grading compares option text, so the
 *  rows must say what the deck shows. Only a rewording is applied: the
 *  same number of options with the key on the same letter. The key keeps
 *  its old text next to the new one, so a page loaded before the deploy
 *  is still graded right; scores already recorded never change. Returns
 *  how many question rows were touched. */
export async function refreshDriveTestOptions(
  quizIds: Array<string | null>,
  manifest: Record<string, unknown>
): Promise<number> {
  let updated = 0
  for (const quizId of quizIds) {
    if (!quizId) continue
    for (const q of deckTestQuestions(manifest)) {
      const [row] = await db
        .select({ id: quizQuestions.id, options: quizQuestions.options, correctAnswers: quizQuestions.correctAnswers })
        .from(quizQuestions)
        .where(and(eq(quizQuestions.quizId, quizId), eq(quizQuestions.question, q.question)))
        .limit(1)
      if (!row) continue
      const options = q.options.map((o) => ({ text: o.text }))
      const correctText = q.options.find((o) => o.letter === q.correct)?.text ?? ""
      if (JSON.stringify(row.options) === JSON.stringify(options) && row.correctAnswers.includes(correctText)) continue
      const oldKey = row.options.findIndex((o) => row.correctAnswers.includes(o.text))
      const newKey = q.options.findIndex((o) => o.letter === q.correct)
      if (row.options.length !== options.length || oldKey !== newKey) {
        console.warn(`  ! "${q.question.slice(0, 60)}…": options restructured, not a rewording; left alone`)
        continue
      }
      await db
        .update(quizQuestions)
        .set({ options, correctAnswers: [...new Set([...row.correctAnswers, correctText])] })
        .where(eq(quizQuestions.id, row.id))
      updated++
    }
  }
  return updated
}

/** Converges the post-test quiz onto POST_TEST_RULES. Earlier deploys
 *  built it with a passing score of 70 and unlimited attempts; attempts
 *  already graded keep their recorded result. */
export async function applyPostTestRules(postTestQuizId: string | null): Promise<void> {
  if (!postTestQuizId) return
  await db.update(quizzes).set(POST_TEST_RULES).where(eq(quizzes.id, postTestQuizId))
}
