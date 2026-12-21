export interface RevealStepText {
  /** Card heading; a titled card drops the a/b/c list letter. */
  title?: string
  texts: string[]
  narration?: string
  cue?: number
}

export interface RevealStepImage {
  image: string
  title?: string
  body?: string
  narration?: string
  cue?: number
}

export interface RevealStepVideo {
  video: {
    src: string
    poster?: string
  }
  narration?: string
  cue?: number
}

export type RevealStep = RevealStepText | RevealStepImage | RevealStepVideo

export interface BasePage {
  id: string
  slide?: number
  kicker?: string
  title?: string
  transcript?: string
  audio?: string
  /** Set by the editor when an instructor replaces the shipped narration
   *  with an upload or recording: the shipped audio, for "restore". */
  audioDefault?: string
  /** The slide's source list (PPTX speaker notes "REFERENSI"), shown in
   *  the Daftar Referensi box under the narration bar. */
  references?: string[]
  /** "ABBR, expansion" entries (PPTX "DAFTAR SINGKATAN"), shown in the
   *  Daftar Singkatan box beside the references. */
  abbreviations?: string[]
}

export interface HeroPage extends BasePage {
  type: "hero"
  title: string
  body?: string
}

export interface DividerPage extends BasePage {
  type: "divider"
  title: string
  body?: string
}

export interface ContentPage extends BasePage {
  type: "content"
  title?: string
  body?: string
  image?: string
  /** "below" stacks the image under the text at reading width; "side" puts
   *  the text beside the image or figures, as the lesion slides do. */
  imageLayout?: "below" | "side"
  /** With `figures`, the caption shared by the whole set. */
  imageCaption?: string
  /** Several photos shown together, each with its own label. */
  figures?: ContentFigure[]
  table?: ContentTable
  /** A demonstration video, shown centred under the text with `imageCaption`
   *  beneath it. It carries its own sound, so the page should have no
   *  `audio` narration competing with it. */
  video?: {
    src: string
    poster?: string
  }
  reveal_steps?: RevealStep[]
  /** Grid columns for `reveal_steps` from `md` up; 3 suits a set of three
   *  or six. Defaults to 2 (DRIVE review: list items in two columns). */
  revealColumns?: 2 | 3
}

export interface ContentFigure {
  image: string
  caption?: string
}

/** A cell that spans several rows ("Sesuai penilaian Dokter Spesialis
 *  Mata" across every Rujuk row); the rows it covers omit that column. */
export interface ContentTableCell {
  text: string
  rowSpan?: number
}

export interface ContentTable {
  head: string[]
  rows: Array<Array<string | ContentTableCell>>
  /** Per-row shade, 0 (lightest) to 2, so a table can grade from
   *  observation to referral; a merged cell takes shade 3. Setting it also
   *  switches the table to the slide palette (black header, centred
   *  columns after the first). */
  rowTones?: number[]
  caption?: string
}

export interface CardItem {
  big?: string
  title?: string
  body: string
  image?: string
  dark?: boolean
}

export interface CardsPage extends BasePage {
  type: "cards"
  title?: string
  intro?: string
  columns?: number
  cards: CardItem[]
  trailingImage?: string
  trailingCaption?: string
  trailingNote?: string
}

export interface HotspotPoint {
  x: number
  y: number
  label: string
  body: string
  audio?: string
}

export interface HotspotMask {
  x: number
  y: number
  w: number
  h: number
}

export interface HotspotPage extends BasePage {
  type: "hotspot"
  kicker?: string
  title: string
  intro?: string
  image: string
  imageCaption?: string
  /** Narrower stage for a square photo, so it fits on one screen. */
  compact?: boolean
  points: HotspotPoint[]
  masks?: HotspotMask[]
}

export interface MatchPair {
  id: string
  left: string
  right: string
}

export interface MatchPage extends BasePage {
  type: "match"
  kicker?: string
  title: string
  intro?: string
  /** Column headings; default to the Modul 1 risk-factor exercise. */
  leftTitle?: string
  rightTitle?: string
  pairs: MatchPair[]
}

export interface LesionCoordinate {
  x: number
  y: number
  label: string
  /** Where the label sits relative to the lesion, in % of the image —
   *  authored when the default (pointing outward from the image centre)
   *  would land the label on another lesion. */
  dx?: number
  dy?: number
}

export interface ImageGradingPage extends BasePage {
  type: "image-grading"
  level?: string
  /** Case number within its level ("Kasus 3"). */
  case?: number
  image: string
  /** The same photo with the deck's drawn arrows and labels, shown once
   *  the answer is revealed (the Contoh Simulasi slides). */
  answerImage?: string
  /** Heading over the options ("Keputusan Tatalaksana:"). */
  question?: string
  instruction?: string
  options: string[]
  correct: string
  /** The photo's grade ("NPDR Berat + EMD"), shown with the answer key. */
  grade?: string
  reasoning: string
  lesions: LesionCoordinate[]
  /** "immediate" (default) reveals the key on the page; "summary" only
   *  records the answer, and the level's grading-summary page scores it
   *  (Modul 4 v5.1: "Hasil Evaluasi Simulasi Level 1/2"). */
  feedback?: "immediate" | "summary"
}

/** Score, answer key and explanations for every `feedback: "summary"`
 *  image-grading case of one level. */
export interface GradingSummaryPage extends BasePage {
  type: "grading-summary"
  title: string
  level: string
}

export interface QuizOption {
  letter: string
  text: string
}

export interface TestQuestion {
  id: string
  question: string
  /** A photo the question refers to ("foto fundus tersebut"). */
  image?: string
  options: QuizOption[]
  correct: string
  explanation: string
  references?: string[]
}

/**
 * A whole multiple-choice test on one slide. `post` is the graded Post
 * Test (the deck's postTestQuizId); `pre` is the ungraded Pre Test (the
 * deck's preTestQuizId, recorded for pre/post comparison only); `practice`
 * is a module's self-check Evaluasi, scored locally and never recorded.
 * The DRIVE team's rule is that Pre and Post Test share one question set,
 * so only the post page carries `questions`; a `practice` page may carry
 * its own module-specific set, and any test page without one falls back to
 * the post test's.
 */
export interface TestPage extends BasePage {
  type: "test"
  mode: "pre" | "post" | "practice"
  title: string
  intro?: string
  questions?: TestQuestion[]
}

/** The course's closing slide (the "Selesai" step): the completion text
 *  and the certificate claim. */
export interface CompletionPage extends BasePage {
  type: "completion"
  title: string
}

export type SlidePage =
  | HeroPage
  | DividerPage
  | ContentPage
  | CardsPage
  | HotspotPage
  | MatchPage
  | ImageGradingPage
  | GradingSummaryPage
  | TestPage
  | CompletionPage

export interface CourseModule {
  id: string
  label: string
  /** The sidebar heading this step sits under ("Modul 1"); also the
   *  badge in the slide header, so a page reads "(Modul 1) BAB 1 – …". */
  group?: string
  /** Announced in the sidebar but not yet written: no pages, never
   *  reached by the linear walk, shown greyed out as "segera hadir". */
  placeholder?: boolean
  pages: SlidePage[]
  completion?: boolean | Record<string, unknown>
}

export interface CourseDefinition {
  schemaVersion: number
  id: string
  title: string
  language: string
  brand?: {
    name: string
    mark: string
    logo?: string
  }
  passingScore?: number
  assessment?: {
    mode: string
  }
  completion?: {
    body?: string
    certificateText?: string
  }
  modules: CourseModule[]
}
