import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { ChevronRight } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"

import { SiteFooter } from "@/components/composed/_shared/site-footer"
import { SiteHeader } from "@/components/composed/_shared/site-header"
import { apiGetPaged } from "@/lib/api"
import type { ContractCourse } from "@workspace/contracts/domain"
import "@/styles/gamatutor.css"

const FEATURES = [
  {
    title: "Interaktif",
    body: "Modul pembelajaran disampaikan dengan fitur narasi audio, video peraga, dan gambar interaktif untuk menciptakan pengalaman belajar yang menyenangkan.",
  },
  {
    title: "Fleksibilitas belajar",
    body: "Modul dapat diakses kapan saja dan di mana saja di sela-sela jadwal pelayanan. Atur ritme belajar secara mandiri dengan fitur kemajuan belajar yang tersimpan secara otomatis dan dapat dilanjutkan kapan saja.",
  },
  {
    title: "Simulasi kasus",
    body: "Skenario kasus dengan beragam temuan foto fundus yang dirancang menyerupai kondisi di lapangan.",
  },
  {
    title: "Sertifikasi",
    body: "Setelah menyelesaikan modul pembelajaran ini peserta akan mendapatkan sertifikat yang terakreditasi.",
  },
]

/**
 * Public landing page (DRIVE Reviu 3, Des 2026), in this order:
 * 1. the burden of diabetes and diabetic retinopathy;
 * 2. Unggulan — four feature cards;
 * 3. the catalogue of every published module, last;
 * then a footer without navigation links. The hero, the grading
 * simulation, the course outline and the closing banner were removed at
 * the DRIVE team's request.
 */
export function LandingPage() {
  const coursesQuery = useQuery({
    queryKey: ["landing-courses"],
    queryFn: () => apiGetPaged<ContractCourse>("/courses?status=published&pageSize=50"),
  })

  const courses = coursesQuery.data?.data ?? []

  return (
    <div className="flex min-h-svh flex-col bg-[#fbfdfe] text-[#0f2a44] dark:bg-background dark:text-foreground">
      <SiteHeader />

      <main className="flex-1">
        {/* 1. BURDEN OF DISEASE */}
        <section className="py-16 sm:py-20 md:py-24" id="beban-penyakit">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 md:px-8">
            <p className="text-xs font-bold tracking-wider text-[#137a77] uppercase dark:text-teal-400">
              Beban Penyakit Diabetes dan Retinopati Diabetika
            </p>
            <div className="mt-4 grid items-end gap-8 lg:grid-cols-[1.5fr_1fr] lg:gap-14">
              <h1 className="text-3xl leading-[1.08] font-extrabold tracking-tight text-[#0f2a44] sm:text-4xl md:text-5xl dark:text-white">
                Indonesia berada di peringkat ke-5 dunia, dengan{" "}
                <em className="text-[#137a77] not-italic">20,4 juta</em> penderita diabetes.
              </h1>
              <p className="text-sm leading-relaxed text-[#46607a] sm:text-base dark:text-slate-300">
                Angka ini diproyeksikan akan meningkat sebanyak 45% pada tahun 2050. Retinopati diabetika dilaporkan
                sebanyak 43,1% dari penderita DM Tipe 2 yang dapat berujung pada kebutaan permanen apabila tidak
                dideteksi sejak dini.
              </p>
            </div>
          </div>
        </section>

        {/* 2. UNGGULAN */}
        <section
          className="border-y border-[#d5e1ea] bg-[#fbfdfe] py-14 dark:border-slate-800 dark:bg-card"
          id="unggulan"
        >
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 md:px-8">
            <h2 className="text-2xl font-extrabold tracking-tight text-[#0f2a44] sm:text-3xl dark:text-white">
              Unggulan
            </h2>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f) => (
                <div key={f.title} className="border-t-2 border-[#5bb4b2] bg-white p-6 shadow-xs dark:bg-background">
                  <h3 className="text-base font-bold text-[#0f2a44] dark:text-white">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#46607a] dark:text-slate-300">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 3. KATALOG MODUL */}
        <section className="bg-[#fbfdfe] py-14 dark:bg-background" id="katalog">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 md:px-8">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#d5e1ea] pb-4 dark:border-slate-800">
              <h2 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-[#0f2a44] sm:text-3xl dark:text-white">
                <span className="inline-block h-6 w-1.5 rounded-full bg-[#5bb4b2]" aria-hidden="true" />
                Katalog Modul
              </h2>
            </div>

            <div className="mt-8">
              {coursesQuery.isLoading ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Skeleton className="h-44 w-full" />
                  <Skeleton className="h-44 w-full" />
                </div>
              ) : courses.length === 0 ? (
                <Card className="p-8 text-center text-sm text-[#6b8196]">
                  Belum ada pelatihan klinis yang diterbitkan saat ini.
                </Card>
              ) : (
                <div className="grid gap-6 sm:grid-cols-2">
                  {courses.map((c) => (
                    <Card
                      key={c.id}
                      className="flex flex-col justify-between border border-[#d5e1ea] bg-white p-6 shadow-xs transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-background"
                    >
                      <div>
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <Badge
                            variant="outline"
                            className="border-slate-200 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            {c.courseType === "offline" ? "Luring (Tatap Muka)" : "Daring Mandiri"}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="border-[#5bb4b2]/40 bg-teal-50/50 text-[11px] font-semibold text-[#137a77] dark:bg-teal-950/30 dark:text-teal-300"
                          >
                            Gratis
                          </Badge>
                        </div>

                        <h3 className="text-base leading-snug font-bold text-[#0f2a44] dark:text-white">{c.title}</h3>
                        {c.shortDescription ? (
                          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#46607a] dark:text-slate-300">
                            {c.shortDescription}
                          </p>
                        ) : null}
                      </div>

                      <div className="mt-5 flex items-center justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-xs font-semibold text-[#137a77] hover:text-[#0e625f] dark:text-teal-400"
                          nativeButton={false}
                          render={<Link to="/courses/$courseId" params={{ courseId: c.id }} />}
                        >
                          Detail Pelatihan
                          <ChevronRight className="ml-1 size-3" />
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  )
}
