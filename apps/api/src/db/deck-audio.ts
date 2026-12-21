import { extractUploadIdFromUrl } from "../modules/uploads/services/uploads.service.js"

type Page = Record<string, unknown> & { id?: unknown; audio?: unknown; audioDefault?: unknown }
type Manifest = Record<string, unknown> & {
  modules?: Array<Record<string, unknown> & { id?: unknown; pages?: Page[] }>
}

/**
 * Narration recorded or uploaded in the editor (DRIVE Reviu 3, item 14)
 * lives in the database's copy of the deck, as a page `audio` pointing at
 * an upload. sync-drive-deck replaces that copy with the shipped deck on
 * every deploy, so before it does, this carries each recorded narration
 * onto the same page (module id + page id) of the shipped deck, keeping
 * the shipped narration as `audioDefault` for the editor's "restore".
 * Pages the shipped deck no longer has drop their recording with them.
 * Pure: returns a new manifest and leaves both inputs untouched.
 */
export function carryOverRecordedAudio(
  shipped: Manifest,
  current: Manifest | null | undefined
): { manifest: Manifest; carried: number } {
  const recorded = new Map<string, string>()
  for (const module of current?.modules ?? []) {
    for (const page of module.pages ?? []) {
      if (typeof page.audio === "string" && extractUploadIdFromUrl(page.audio)) {
        recorded.set(`${String(module.id)}/${String(page.id)}`, page.audio)
      }
    }
  }

  let carried = 0
  const modules = (shipped.modules ?? []).map((module) => ({
    ...module,
    pages: (module.pages ?? []).map((page) => {
      const audio = recorded.get(`${String(module.id)}/${String(page.id)}`)
      if (!audio) return page
      carried++
      const next: Page = { ...page, audio }
      if (typeof page.audio === "string") next.audioDefault = page.audio
      else delete next.audioDefault
      return next
    }),
  }))
  return { manifest: { ...shipped, modules }, carried }
}
