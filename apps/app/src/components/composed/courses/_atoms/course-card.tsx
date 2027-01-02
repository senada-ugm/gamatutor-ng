import { Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import type { ContractCourse, ContractEnrollment } from "@workspace/contracts/domain"

import { CourseThumbnail } from "./course-thumbnail"
import { apiSend } from "@/lib/api"
import { LEVEL_LABELS } from "@/lib/labels"

export type CourseLearningState = "baru" | "berjalan" | "lulus"

const STATUS_CONFIG: Record<CourseLearningState, { label: string; badgeClass: string; cta: string }> = {
  baru: {
    label: "Belum dimulai",
    badgeClass: "bg-muted text-muted-foreground border-transparent",
    cta: "Daftar Pelatihan",
  },
  berjalan: {
    label: "Sedang berjalan",
    badgeClass: "bg-[#eaf3fb] text-[#2d77c2] dark:bg-blue-950 dark:text-blue-300 border-blue-200 dark:border-blue-800",
    cta: "Lanjutkan Belajar",
  },
  lulus: {
    label: "Lulus",
    badgeClass:
      "bg-[#e5f4ea] text-[#2c7a4b] dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
    cta: "Buka Kembali",
  },
}

interface CourseCardProps {
  course: ContractCourse
  status?: CourseLearningState
  showCta?: boolean
}

export function CourseCard({ course, status, showCta = true }: CourseCardProps) {
  const stateConfig = status ? STATUS_CONFIG[status] : null
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [enrolling, setEnrolling] = useState(false)
  const targetHref =
    status && (status === "berjalan" || status === "lulus")
      ? { to: "/learn/$courseId" as const, params: { courseId: course.id } }
      : { to: "/courses/$courseId" as const, params: { courseId: course.id } }

  // A new participant enrolls straight from the catalog and lands in the
  // course (Review 4: the course detail page in between is gone). The
  // training is free, so enrolling is a single POST.
  const enrollsHere = status === "baru"
  async function enrollAndStart(event: React.MouseEvent) {
    event.preventDefault()
    if (enrolling) return
    setEnrolling(true)
    try {
      const saved = await apiSend<ContractEnrollment>("POST", "/enrollments", {
        courseId: course.id,
        enrollmentType: "free",
      })
      void queryClient.invalidateQueries({ queryKey: ["my-enrollments"] })
      if (saved.status === "registered") {
        toast.success("Pendaftaran berhasil", { description: "Menunggu persetujuan penyelenggara." })
        return
      }
      toast.success("Pendaftaran berhasil", { description: "Selamat belajar." })
      await navigate({ to: "/learn/$courseId", params: { courseId: course.id } })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Pendaftaran gagal. Silakan coba lagi.")
    } finally {
      setEnrolling(false)
    }
  }
  const onOpen = enrollsHere ? (event: React.MouseEvent) => void enrollAndStart(event) : undefined

  return (
    <Card className="flex h-full flex-col overflow-hidden pt-0 transition-shadow hover:shadow-md">
      <Link {...targetHref} onClick={onOpen} className="relative block">
        <CourseThumbnail thumbnail={course.thumbnail} className="aspect-video w-full" />
        {stateConfig ? (
          <div className="absolute top-2.5 left-2.5">
            <Badge className={`font-semibold shadow-xs ${stateConfig.badgeClass}`}>{stateConfig.label}</Badge>
          </div>
        ) : null}
      </Link>

      <CardContent className="flex flex-1 flex-col justify-between space-y-3 p-4">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <Link {...targetHref} onClick={onOpen}>
              <h3 className="line-clamp-3 text-base leading-snug font-semibold tracking-tight text-foreground transition-colors hover:text-primary">
                {course.title}
              </h3>
            </Link>
            <Badge variant="outline" className="shrink-0 font-medium">
              Gratis
            </Badge>
          </div>

          {course.shortDescription ? (
            <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{course.shortDescription}</p>
          ) : null}
        </div>

        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{LEVEL_LABELS[course.level] ?? course.level}</span>
            {course.participantCount > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{course.participantCount} peserta</span>
              </>
            ) : null}
          </div>

          {showCta ? (
            <Button
              size="sm"
              variant={status === "berjalan" ? "default" : "outline"}
              className={`w-full font-semibold ${
                status === "berjalan" ? "bg-[#173a5e] text-white hover:bg-[#132d47]" : ""
              }`}
              disabled={enrolling}
              nativeButton={false}
              render={<Link {...targetHref} onClick={onOpen} />}
            >
              {enrolling ? "Mendaftarkan…" : (stateConfig?.cta ?? "Daftar Pelatihan")}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
