/**
 * Public site footer — the DRIVE Learn colophon:
 * "DRIVE Learn · Pelatihan Skrining Retinopati Diabetika". No navigation
 * links (DRIVE Reviu 3): the header already carries Kursus and Masuk.
 */
export function SiteFooter() {
  return (
    <footer className="border-t border-[#d5e1ea] bg-[#fbfdfe] py-8 text-xs text-[#6b8196] dark:border-slate-800 dark:bg-background dark:text-slate-400">
      <div className="mx-auto max-w-[1200px] px-4 text-center sm:px-6 sm:text-left md:px-8">
        <p className="leading-relaxed">
          <span className="font-bold text-[#0f2a44] dark:text-white">DRIVE Learn</span> · Pelatihan Skrining Retinopati
          Diabetika
        </p>
      </div>
    </footer>
  )
}
