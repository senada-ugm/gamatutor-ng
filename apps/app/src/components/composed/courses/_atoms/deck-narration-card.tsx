import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Mic, RotateCcw, Square, Trash2, Upload, Volume2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { Label } from "@workspace/ui/components/label"
import { NativeSelect, NativeSelectOption } from "@workspace/ui/components/native-select"

import { apiGet, apiSend } from "@/lib/api"
import { uploadFile } from "@/lib/uploads"
import type { CourseDefinition, SlidePage } from "@/lib/content/course-types"
import type { ContractSlideDeck } from "@workspace/contracts/domain"

/**
 * Per-slide narration authoring for an attached interactive deck: an
 * instructor uploads an audio file or records one in the browser
 * (MediaRecorder), it lands in storage through /uploads, and its URL is
 * written to the page's `audio` in the deck manifest. The server claims
 * the upload for the course when the manifest is saved, and the deploy
 * sync keeps recorded narration (see apps/api/src/db/deck-audio.ts).
 */

const ACCEPT = ".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a"

/** The recorder formats we try, best first, and the extension each must
 *  be stored under so the server's sniffing reads it as audio. */
const RECORDING_FORMATS: { mime: string; ext: string }[] = [
  { mime: "audio/mp4", ext: "m4a" },
  { mime: "audio/webm;codecs=opus", ext: "weba" },
  { mime: "audio/webm", ext: "weba" },
  { mime: "audio/ogg;codecs=opus", ext: "ogg" },
]

function isUploadUrl(url: string | undefined): boolean {
  return typeof url === "string" && url.includes("/v1/uploads/")
}

/** Whether the player plays narration on this page. A cover (hero) page
 *  has no narration bar, and a video page plays its own sound, so the
 *  editor does not offer them (interactive-slide-viewer.tsx). */
function hasNarrationBar(page: SlidePage): boolean {
  if (page.type === "hero") return false
  return !(page.type === "content" && page.video)
}

function pageLabel(page: SlidePage, index: number): string {
  const head = [page.kicker, page.title].filter(Boolean).join(" — ")
  return `${index + 1}. ${head || page.id}`
}

export function DeckNarrationCard({ courseId }: { courseId: string }) {
  const queryClient = useQueryClient()
  const deck = useQuery({
    queryKey: ["slide-deck", courseId],
    queryFn: () => apiGet<ContractSlideDeck>(`/courses/${courseId}/slide-deck`),
    retry: false,
    staleTime: 5 * 60 * 1000,
  })
  const manifest = deck.data?.manifest as unknown as CourseDefinition | undefined
  const modules = (manifest?.modules ?? []).filter((m) => !m.placeholder && m.pages.some(hasNarrationBar))
  const [moduleId, setModuleId] = useState<string>("")
  const activeModule = modules.find((m) => m.id === moduleId) ?? modules[0]

  const save = useMutation({
    mutationFn: (next: CourseDefinition) =>
      apiSend<ContractSlideDeck>("PUT", `/courses/${courseId}/slide-deck`, {
        schemaVersion: deck.data?.schemaVersion ?? 1,
        manifest: next,
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["slide-deck", courseId] }),
  })

  if (!manifest || modules.length === 0 || !activeModule) return null

  /** Writes one page's narration into a copy of the manifest and saves it. */
  async function setPageAudio(pageId: string, change: { audio: string } | "restore") {
    if (!manifest || !activeModule) return
    const next = structuredClone(manifest)
    const page = next.modules.find((m) => m.id === activeModule.id)?.pages.find((p) => p.id === pageId)
    if (!page) throw new Error("Slide tidak ditemukan di deck")
    if (change === "restore") {
      if (page.audioDefault) page.audio = page.audioDefault
      else delete page.audio
      delete page.audioDefault
    } else {
      // Keep the shipped narration once, so it can be restored later.
      if (page.audio && !isUploadUrl(page.audio) && !page.audioDefault) page.audioDefault = page.audio
      page.audio = change.audio
    }
    await save.mutateAsync(next)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Volume2 className="size-4 text-primary" />
          Narasi Audio Slide
        </CardTitle>
        <CardDescription>
          Ganti narasi tiap slide dengan mengunggah file audio (MP3, WAV, M4A) atau merekam langsung dari mikrofon.
          Perubahan langsung dipakai peserta.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-w-sm space-y-1.5">
          <Label htmlFor="narration-module">Modul</Label>
          <NativeSelect
            id="narration-module"
            value={activeModule.id}
            onChange={(e) => setModuleId(e.target.value)}
            className="w-full"
          >
            {modules.map((m) => (
              <NativeSelectOption key={m.id} value={m.id}>
                {[m.group, m.label].filter(Boolean).join(" · ")}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <ul className="divide-y rounded-lg border">
          {activeModule.pages.map(
            (page, index) =>
              hasNarrationBar(page) && (
                <NarrationRow
                  key={`${activeModule.id}/${page.id}`}
                  page={page}
                  label={pageLabel(page, index)}
                  onSave={(change) => setPageAudio(page.id, change)}
                />
              )
          )}
        </ul>
      </CardContent>
    </Card>
  )
}

type RowState =
  | { kind: "idle" }
  | { kind: "recording"; seconds: number }
  | { kind: "review"; file: File; previewUrl: string }
  | { kind: "saving"; progress: number }

function NarrationRow({
  page,
  label,
  onSave,
}: {
  page: SlidePage
  label: string
  onSave: (change: { audio: string } | "restore") => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const timerRef = useRef<number | null>(null)
  const [state, setState] = useState<RowState>({ kind: "idle" })

  // Release the mic, the timer and any preview URL when the row goes away.
  useEffect(
    () => () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      recorderRef.current?.stream.getTracks().forEach((t) => t.stop())
    },
    []
  )
  useEffect(() => {
    if (state.kind !== "review") return
    return () => URL.revokeObjectURL(state.previewUrl)
  }, [state])

  async function upload(file: File) {
    setState({ kind: "saving", progress: 0 })
    try {
      const { promise } = uploadFile(file, "audio", (progress) => setState({ kind: "saving", progress }))
      const uploaded = await promise
      await onSave({ audio: uploaded.url })
      toast.success("Narasi tersimpan", { description: label })
      setState({ kind: "idle" })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan narasi")
      setState({ kind: "idle" })
    }
  }

  async function startRecording() {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Browser ini tidak mendukung perekaman audio. Gunakan Chrome, Edge, Firefox, atau Safari terbaru.")
      return
    }
    const format = RECORDING_FORMATS.find((f) => MediaRecorder.isTypeSupported(f.mime))
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      toast.error("Akses mikrofon ditolak. Izinkan mikrofon untuk situs ini di pengaturan browser, lalu coba lagi.")
      return
    }
    const recorder = new MediaRecorder(stream, format ? { mimeType: format.mime } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data)
    }
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      if (timerRef.current) window.clearInterval(timerRef.current)
      const type = recorder.mimeType || format?.mime || "audio/webm"
      const ext = RECORDING_FORMATS.find((f) => type.startsWith(f.mime.split(";")[0]))?.ext ?? "weba"
      const blob = new Blob(chunks, { type })
      if (blob.size === 0) {
        toast.error("Rekaman kosong. Periksa mikrofon Anda, lalu rekam ulang.")
        setState({ kind: "idle" })
        return
      }
      const file = new File([blob], `narasi-${page.id}.${ext}`, { type: type.split(";")[0] })
      setState({ kind: "review", file, previewUrl: URL.createObjectURL(blob) })
    }
    recorderRef.current = recorder
    recorder.start()
    setState({ kind: "recording", seconds: 0 })
    const startedAt = Date.now()
    timerRef.current = window.setInterval(
      () => setState({ kind: "recording", seconds: Math.floor((Date.now() - startedAt) / 1000) }),
      500
    )
  }

  const busy = state.kind === "saving"
  const custom = isUploadUrl(page.audio)

  return (
    <li className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium" title={label}>
          {label}
        </span>
        {custom ? (
          <Badge variant="secondary">Narasi diganti</Badge>
        ) : page.audio ? null : (
          <Badge variant="outline">Belum ada narasi</Badge>
        )}
      </div>

      {state.kind === "review" ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/50 p-2">
          <audio controls src={state.previewUrl} className="h-9 max-w-full" />
          <Button type="button" size="sm" onClick={() => void upload(state.file)}>
            Simpan Rekaman
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setState({ kind: "idle" })}>
            Buang
          </Button>
        </div>
      ) : page.audio ? (
        <audio controls preload="none" src={page.audio} className="h-9 w-full max-w-md" />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ""
            if (file) void upload(file)
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-2"
          disabled={busy || state.kind === "recording"}
          onClick={() => inputRef.current?.click()}
        >
          <Upload className="size-4" />
          Upload Audio
        </Button>
        {state.kind === "recording" ? (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="gap-2"
            onClick={() => recorderRef.current?.stop()}
          >
            <Square className="size-3.5" />
            Berhenti ({Math.floor(state.seconds / 60)}:{String(state.seconds % 60).padStart(2, "0")})
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-2"
            disabled={busy}
            onClick={() => void startRecording()}
          >
            <Mic className="size-4" />
            Rekam
          </Button>
        )}
        {custom ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="gap-2"
            disabled={busy || state.kind === "recording"}
            onClick={() => {
              setState({ kind: "saving", progress: 1 })
              onSave("restore")
                .then(() =>
                  toast.success(page.audioDefault ? "Narasi bawaan dikembalikan" : "Narasi dihapus", {
                    description: label,
                  })
                )
                .catch((err: unknown) =>
                  toast.error(err instanceof Error ? err.message : "Gagal menyimpan perubahan narasi")
                )
                .finally(() => setState({ kind: "idle" }))
            }}
          >
            {page.audioDefault ? <RotateCcw className="size-4" /> : <Trash2 className="size-4" />}
            {page.audioDefault ? "Kembalikan Narasi Bawaan" : "Hapus Narasi"}
          </Button>
        ) : null}
        {busy ? (
          <span className="text-xs text-muted-foreground" role="status">
            Menyimpan… {Math.round(state.progress * 100)}%
          </span>
        ) : null}
      </div>
    </li>
  )
}
