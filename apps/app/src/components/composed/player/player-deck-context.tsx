import { createContext, useCallback, useContext, useMemo, useState } from "react"

/**
 * Deck navigation state shared between the player shell's steps sidebar
 * and the interactive slide viewer — the gamatutor-ng player's sidebar
 * model: modules are steps the learner walks in order, with an active
 * step, done steps behind it, and forward modules locked until reached.
 * `furthest` persists in sessionStorage so a reload keeps the learner's
 * place without inventing a server-side resume model.
 */
export interface DeckModuleStep {
  id: string
  label: string
  group?: string
  placeholder?: boolean
}

interface PlayerDeckContextValue {
  modules: DeckModuleStep[]
  activeModuleId: string | null
  furthestModuleIdx: number
  /** The viewer reports every slide it lands on. */
  onSlideChange: (moduleId: string, moduleIdx: number) => void
  /** Merges server-persisted furthest progress into the sidebar state
   *  (monotonic — never rolls back progress already unlocked). */
  hydrateFurthest: (moduleIdx: number) => void
  /** The pending sidebar jump request (nonce increments per click so
   *  same-module repeats still retrigger) — the viewer navigates on it. */
  requestJump: (moduleId: string) => void
  jump: { moduleId: string; nonce: number } | null
}

const PlayerDeckContext = createContext<PlayerDeckContextValue | null>(null)

// The saved value is a step index, so the version goes up whenever the
// outline is renumbered; an old index would unlock the wrong steps.
// v2: the 29 Okt 2026 restructure. v3: Modul 3 grew from placeholders to
// its seven BAB. v4: the 14 Nov 2026 front matter (Halaman Muka … Capaian
// Pembelajaran) ahead of the Pre Test. v5: Modul 2's BAB written (19 Nov
// 2026) and Modul 4's simulation split into Contoh, Level 1 and Level 2.
function storageKey(courseId: string) {
  return `lms.deck-progress.v5.${courseId}`
}

export function PlayerDeckProvider({
  courseId,
  modules,
  children,
}: {
  courseId: string
  modules: DeckModuleStep[]
  children: React.ReactNode
}) {
  const [activeModuleId, setActiveModuleId] = useState<string | null>(modules[0]?.id ?? null)
  const [furthestModuleIdx, setFurthestModuleIdx] = useState(() => {
    try {
      const raw = sessionStorage.getItem(storageKey(courseId))
      const idx = raw == null ? NaN : Number(raw)
      return Number.isInteger(idx) && idx >= 0 && idx < modules.length ? idx : 0
    } catch {
      return 0
    }
  })
  const [jump, setJump] = useState<{ moduleId: string; nonce: number } | null>(null)

  const onSlideChange = useCallback(
    (moduleId: string, moduleIdx: number) => {
      setActiveModuleId(moduleId)
      setFurthestModuleIdx((prev) => {
        const next = Math.max(prev, moduleIdx)
        try {
          sessionStorage.setItem(storageKey(courseId), String(next))
        } catch {
          // Session storage blocked — progress just won't survive a reload.
        }
        return next
      })
    },
    [courseId]
  )

  const hydrateFurthest = useCallback(
    (moduleIdx: number) => {
      if (!Number.isInteger(moduleIdx) || moduleIdx <= 0) return
      const clamped = Math.min(moduleIdx, Math.max(0, modules.length - 1))
      setFurthestModuleIdx((prev) => {
        const next = Math.max(prev, clamped)
        try {
          sessionStorage.setItem(storageKey(courseId), String(next))
        } catch {
          // Session storage blocked — server state remains source of truth.
        }
        return next
      })
    },
    [courseId, modules.length]
  )

  const requestJump = useCallback((moduleId: string) => {
    setJump({ moduleId, nonce: Date.now() })
  }, [])

  const value = useMemo(
    () => ({ modules, activeModuleId, furthestModuleIdx, onSlideChange, hydrateFurthest, requestJump, jump }),
    [modules, activeModuleId, furthestModuleIdx, onSlideChange, hydrateFurthest, requestJump, jump]
  )

  return <PlayerDeckContext.Provider value={value}>{children}</PlayerDeckContext.Provider>
}

export function usePlayerDeck(): PlayerDeckContextValue | null {
  return useContext(PlayerDeckContext)
}
