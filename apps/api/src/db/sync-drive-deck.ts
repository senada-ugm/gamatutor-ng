/**
 * Converges an already-seeded database onto the shipped DRIVE deck.
 *
 *   tsx src/db/sync-drive-deck.ts
 *
 * seed.ts writes the deck only when it creates the course, so content
 * revisions (new transcripts, pages, images) would never reach a database
 * that has real learners. This replaces the deck manifest (keeping any
 * narration recorded in the editor, see deck-audio.ts), resets the course's
 * title, descriptions and cover to the shipped ones, creates the Pre
 * Test / Post Test quizzes if either is missing (the Pre Test arrived with
 * the 29 Okt 2026 restructure), and refreshes both quizzes' explanations
 * in place, plus any option the deck rewords (the answer key keeps its old
 * text too). Questions are left alone, and so is an answer key that moved:
 * past attempts were graded against them. Idempotent.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { eq } from "drizzle-orm"
import { db } from "./index.js"
import { courses, slideDecks } from "./app-schema.js"
import {
  applyPostTestRules,
  deckTestQuestions,
  ensureDriveTestQuizzes,
  refreshDriveTestExplanations,
  refreshDriveTestOptions,
} from "./drive-tests.js"
import {
  DRIVE_COURSE_DESCRIPTION,
  DRIVE_COURSE_SHORT_DESCRIPTION,
  DRIVE_COURSE_THUMBNAIL,
  DRIVE_COURSE_TITLE,
} from "./drive-course.js"
import { carryOverRecordedAudio } from "./deck-audio.js"
import { collectUploadIds, releaseUpload } from "../modules/uploads/services/uploads.service.js"

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("./seed-data/drive-retinopati.deck.json", import.meta.url)), "utf-8")
) as Record<string, unknown> & { modules: Array<{ id: string; pages: Array<Record<string, unknown>> }> }

const [course] = await db.select().from(courses).where(eq(courses.slug, "drive-retinopati")).limit(1)
if (!course) {
  console.log("sync-drive-deck: no DRIVE course yet (the seed creates it); nothing to do")
  process.exit(0)
}

const [existing] = await db
  .select({ manifest: slideDecks.manifest })
  .from(slideDecks)
  .where(eq(slideDecks.courseId, course.id))
  .limit(1)
if (!existing) {
  // A half-finished seed; re-seeding (not this script) builds the deck.
  console.log(`sync-drive-deck: DRIVE course ${course.id} has no slide deck; run the seed`)
  process.exit(0)
}

// Narration the DRIVE team recorded in the editor survives the deploy.
const merged = carryOverRecordedAudio(manifest, existing.manifest as Parameters<typeof carryOverRecordedAudio>[1])
await db.transaction(async (tx) => {
  await tx
    .update(slideDecks)
    .set({ manifest: merged.manifest, schemaVersion: 1, updatedAt: new Date() })
    .where(eq(slideDecks.courseId, course.id))
  // A recording whose page left the shipped deck goes back to the sweep.
  const kept = collectUploadIds(merged.manifest)
  for (const id of collectUploadIds(existing.manifest)) if (!kept.has(id)) await releaseUpload(id, tx)
})
console.log(
  `sync-drive-deck: manifest updated (${manifest.modules.length} modules, ${merged.carried} recorded narrations kept)`
)

await db
  .update(courses)
  .set({
    title: DRIVE_COURSE_TITLE,
    shortDescription: DRIVE_COURSE_SHORT_DESCRIPTION,
    description: DRIVE_COURSE_DESCRIPTION,
    thumbnail: DRIVE_COURSE_THUMBNAIL,
  })
  .where(eq(courses.id, course.id))
console.log("sync-drive-deck: course title, descriptions and thumbnail updated")

const { postTestQuizId, preTestQuizId } = await ensureDriveTestQuizzes(course.id, manifest)
await applyPostTestRules(postTestQuizId)
console.log("sync-drive-deck: post-test rules applied (passing score 80, 1 + 3 remedial attempts)")
const updated = await refreshDriveTestExplanations([postTestQuizId, preTestQuizId], manifest)
const reworded = await refreshDriveTestOptions([postTestQuizId, preTestQuizId], manifest)
console.log(`sync-drive-deck: ${reworded} reworded test options carried into the quizzes`)

console.log(
  `sync-drive-deck: ${updated} test explanations refreshed (${deckTestQuestions(manifest).length} questions × pre/post)`
)
process.exit(0)
