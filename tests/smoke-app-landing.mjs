/**
 * Smoke script verifying apps/app's DRIVE Learn landing page (Reviu 3 layout)
 * and public certificate verification flow (run against live dev server):
 *   pnpm --filter api dev
 *   pnpm --filter app dev          # :3030
 *   node tests/smoke-app-landing.mjs
 */
import { chromium } from "playwright"

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3030"
const API = process.env.SMOKE_API_URL ?? "http://localhost:8010"
const ADMIN = { email: "admin@lms.dev", password: "correcthorsebatterystaple" }
const STAMP = Date.now()
let failures = 0

async function expect(name, fn) {
  try {
    await fn()
    console.log(`PASS ${name}`)
  } catch (err) {
    failures++
    console.error(`FAIL ${name}: ${err.message}`)
  }
}

const browser = await chromium.launch(process.env.SMOKE_CHROMIUM ? { executablePath: process.env.SMOKE_CHROMIUM } : {})
const page = await browser.newPage()

// --- Seed: published course + certificate via API ---
const adminCtx = await browser.newContext()
const admin = await adminCtx.newPage()
await admin.goto(`${BASE}/login`)
await admin.locator("#email").fill(ADMIN.email)
await admin.locator("#password").fill(ADMIN.password)
await admin.getByRole("button", { name: "Masuk", exact: true }).click()
await admin.waitForURL("**/dashboard", { timeout: 8000 })

const insts = await (await admin.request.get(`${API}/v1/institutions?pageSize=1`)).json()
const institutionId = insts?.data?.[0]?.id

const courseRes = await admin.request.post(`${API}/v1/courses`, {
  data: {
    title: `Landing Test Retinopati ${STAMP}`,
    shortDescription: "Pelatihan skrining retinopati klinis terakreditasi.",
    institutionId,
    courseType: "online",
    isDisabilityFriendly: false,
    supportedDisabilityTypes: [],
  },
})
const courseId = (await courseRes.json()).data.id
await admin.request.post(`${API}/v1/courses/${courseId}/publish`)

// Create enrollment and graduate to auto-issue a certificate
await admin.request.post(`${API}/v1/enrollments`, { data: { courseId } })
const enrollments = await (await admin.request.get(`${API}/v1/enrollments?courseId=${courseId}&pageSize=10`)).json()
const enrollmentId = enrollments?.data?.[0]?.id
await admin.request.patch(`${API}/v1/enrollments/${enrollmentId}`, { data: { status: "selected" } })
const graduated = await (
  await admin.request.patch(`${API}/v1/enrollments/${enrollmentId}`, {
    data: { status: "graduated" },
  })
).json()
const certificateId = graduated?.data?.certificateId
const certRes = await admin.request.get(`${API}/v1/certificates/${certificateId}`)
const verificationCode = (await certRes.json())?.data?.verificationCode
await adminCtx.close()

// ================= ANONYMOUS VISITOR CHECKS =================

await page.goto(`${BASE}/`, { timeout: 30000 })

await expect("anonymous visitor stays on root route (no redirect away)", async () => {
  if (new URL(page.url()).pathname !== "/") throw new Error(`URL was ${page.url()}`)
})

await expect("landing header renders DRIVE Learn brand and eye icon mark", async () => {
  await page.getByText("DRIVE").first().waitFor({ timeout: 8000 })
  await page.getByText("Learn").first().waitFor({ timeout: 8000 })
  await page.locator("header svg").first().waitFor({ timeout: 8000 })
})

await expect("landing header contains Kursus link", async () => {
  const link = page.getByRole("link", { name: "Kursus" }).first()
  await link.waitFor({ timeout: 8000 })
})

await expect("burden of disease section comes first (Reviu 3)", async () => {
  const first = page.locator("main > section").first()
  if ((await first.getAttribute("id")) !== "beban-penyakit") throw new Error("first section is not #beban-penyakit")
  await first.getByText(/20,4 juta/i).waitFor({ timeout: 8000 })
  await first.getByText(/43,1% dari penderita DM Tipe 2/).waitFor({ timeout: 8000 })
})

await expect("Unggulan shows the four feature cards", async () => {
  const unggulan = page.locator("#unggulan")
  for (const title of ["Interaktif", "Fleksibilitas belajar", "Simulasi kasus", "Sertifikasi"]) {
    await unggulan.getByRole("heading", { name: title, exact: true }).waitFor({ timeout: 8000 })
  }
})

await expect("removed sections stay gone: hero, simulation, course outline, closing banner", async () => {
  for (const sel of ["#hero", "#simulasi", "#materi"]) {
    if ((await page.locator(sel).count()) > 0) throw new Error(`${sel} should be removed`)
  }
  if ((await page.getByText("Siap membaca fundus pertama Anda?").count()) > 0) throw new Error("closing banner present")
})

await expect("module catalogue is the last section and lists published courses", async () => {
  const last = page.locator("main > section").last()
  if ((await last.getAttribute("id")) !== "katalog") throw new Error("last section is not #katalog")
  await last.getByText(`Landing Test Retinopati ${STAMP}`).first().waitFor({ timeout: 8000 })
})

await expect("footer renders the colophon without navigation links", async () => {
  await page.getByText(/DRIVE Learn · Pelatihan Skrining Retinopati Diabetika/i).waitFor({ timeout: 8000 })
  const links = await page.locator("footer a").count()
  if (links > 0) throw new Error(`footer has ${links} links`)
})

// ================= PUBLIC CERTIFICATE VERIFICATION =================

await page.goto(`${BASE}/certificates/verify`, { timeout: 30000 })

await expect("public certificate verify page renders without authentication", async () => {
  await page.getByText("Verifikasi Sertifikat Resmi").first().waitFor({ timeout: 8000 })
  await page.locator("input[name='code']").waitFor({ timeout: 8000 })
})

await page.locator("input[name='code']").fill(verificationCode)
await page.getByRole("button", { name: "Verifikasi" }).click()

await expect("verification validates the official certificate and shows Sah badge", async () => {
  await page.getByText("Sah", { exact: true }).waitFor({ timeout: 8000 })
  await page.getByText("Sertifikat Terverifikasi Asli", { exact: false }).waitFor({ timeout: 8000 })
  await page.getByText("LMS Admin").first().waitFor({ timeout: 8000 })
  await page.getByText(`Landing Test Retinopati ${STAMP}`).first().waitFor({ timeout: 8000 })
})

// ================= AUTHENTICATED USER CHECKS =================

const userContext = await browser.newContext()
const userPage = await userContext.newPage()
await userPage.goto(`${BASE}/login`)

await expect("login page renders the background video", async () => {
  await userPage.locator("video").first().waitFor({ timeout: 8000 })
  await userPage.locator("video source[src='/videos/auth-bg.mp4']").waitFor({ state: "attached", timeout: 8000 })
})

await userPage.locator("#email").fill(ADMIN.email)
await userPage.locator("#password").fill(ADMIN.password)
await userPage.getByRole("button", { name: "Masuk", exact: true }).click()
await userPage.waitForURL("**/dashboard", { timeout: 8000 })

// Go to root landing page as authenticated user
await userPage.goto(`${BASE}/`, { timeout: 30000 })

await expect("authenticated user visiting root stays on landing page", async () => {
  if (new URL(userPage.url()).pathname !== "/") throw new Error(`URL was ${userPage.url()}`)
})

await expect("authenticated landing header displays Beranda button", async () => {
  await userPage.getByRole("button", { name: "Beranda" }).first().waitFor({ timeout: 8000 })
  const dasbor = await userPage.locator("header").getByRole("link", { name: "Dasbor" }).count()
  if (dasbor > 0) throw new Error("Dasbor link should be replaced by Beranda button")
})

await userContext.close()
await browser.close()

if (failures > 0) {
  console.error(`\n${failures} FAILURE(S)`)
  process.exit(1)
}
console.log("\nALL PASS")
