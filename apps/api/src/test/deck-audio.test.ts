import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { carryOverRecordedAudio } from "../db/deck-audio.js"
import { collectUploadIds } from "../modules/uploads/services/uploads.service.js"

/**
 * Narration recorded in the editor must survive sync-drive-deck, which
 * replaces the DRIVE deck with the shipped one on every deploy.
 */
const REC = "https://drive-learn.example/v1/uploads/upl_rec1/file"
const shipped = () => ({
  title: "DRIVE",
  modules: [
    {
      id: "modul1",
      pages: [
        { id: "p1", audio: "/content/a/p1.mp3" },
        { id: "p2", audio: "/content/a/p2.mp3" },
      ],
    },
  ],
})

describe("deck narration — carryOverRecordedAudio", () => {
  it("keeps a recorded narration on its page and remembers the shipped one", () => {
    const current = {
      modules: [{ id: "modul1", pages: [{ id: "p2", audio: REC, audioDefault: "/content/a/p2.mp3" }] }],
    }
    const { manifest, carried } = carryOverRecordedAudio(shipped(), current)
    assert.equal(carried, 1)
    assert.deepEqual(manifest.modules?.[0]?.pages?.[1], { id: "p2", audio: REC, audioDefault: "/content/a/p2.mp3" })
    assert.deepEqual(manifest.modules?.[0]?.pages?.[0], { id: "p1", audio: "/content/a/p1.mp3" })
  })

  it("a shipped narration in the database is not a recording: the shipped deck wins", () => {
    const current = { modules: [{ id: "modul1", pages: [{ id: "p1", audio: "/content/old/p1.mp3" }] }] }
    const { manifest, carried } = carryOverRecordedAudio(shipped(), current)
    assert.equal(carried, 0)
    assert.equal(manifest.modules?.[0]?.pages?.[0]?.audio, "/content/a/p1.mp3")
  })

  it("matches by module and page id, so a page the shipped deck dropped loses its recording", () => {
    const current = { modules: [{ id: "modul2", pages: [{ id: "p1", audio: REC }] }] }
    const { manifest, carried } = carryOverRecordedAudio(shipped(), current)
    assert.equal(carried, 0)
    assert.equal(collectUploadIds(manifest).size, 0)
  })

  it("a page with no shipped narration gets the recording and no audioDefault", () => {
    const base = { modules: [{ id: "m", pages: [{ id: "p", audioDefault: "/stale.mp3" }] }] }
    const current = { modules: [{ id: "m", pages: [{ id: "p", audio: REC }] }] }
    const { manifest } = carryOverRecordedAudio(base, current)
    assert.deepEqual(manifest.modules?.[0]?.pages?.[0], { id: "p", audio: REC })
  })

  it("leaves both inputs untouched and copes with no database deck", () => {
    const s = shipped()
    const before = JSON.stringify(s)
    assert.equal(carryOverRecordedAudio(s, null).carried, 0)
    assert.equal(JSON.stringify(s), before)
  })
})

describe("deck uploads — collectUploadIds", () => {
  it("finds upload URLs at any depth and ignores everything else", () => {
    const ids = collectUploadIds({
      modules: [
        { pages: [{ audio: REC, image: "/content/x.png", steps: [{ src: "https://x/v1/uploads/upl_2/file" }] }] },
      ],
      note: "upl_3 is not a URL",
    })
    assert.deepEqual([...ids].sort(), ["upl_2", "upl_rec1"])
  })
})
