import { AnchorButton } from "@shared/components/admin/link-button"
import { PageHeader } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@shared/components/ui/tabs"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { DownloadIcon, SlidersHorizontalIcon } from "lucide-react"
import { useState } from "react"
import { RecheckButton } from "../../components/page"
import { recheckAllText } from "../../lib/discount"
import { GeraiList } from "./gerai-list"
import { RequestList } from "./permintaan"
import { Policy } from "./policy"
import { type Tab, META } from "./types"

export function TarifPage() {
  const { tab: raw } = useSearch({ strict: false }) as { tab?: string }
  const tab: Tab = raw === "permintaan" || raw === "kebijakan" ? raw : "gerai"
  const navigate = useNavigate()
  const [reloadTick, setReloadTick] = useState(0)
  const meta = META[tab]
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader title={meta.title} description={meta.description}>
        {tab === "gerai" ? (
          <>
            <RecheckButton
              label="Verifikasi Ulang Diskon"
              busyLabel="Memverifikasi…"
              path="/tarif/verifikasi-ulang"
              onDone={() => setReloadTick((k) => k + 1)}
              done={(d) => recheckAllText(d as Parameters<typeof recheckAllText>[0])}
            />
            <Button variant="outline" onClick={() => void navigate({ to: "/tarif", search: { tab: "kebijakan" } })}>
              <SlidersHorizontalIcon aria-hidden /> Kebijakan &amp; Master
            </Button>
          </>
        ) : null}
        {tab === "permintaan" ? (
          <AnchorButton variant="outline" href="/api/owner/tarif/permintaan.csv">
            <DownloadIcon aria-hidden /> Unduh CSV
          </AnchorButton>
        ) : null}
        {tab === "kebijakan" ? (
          <Button variant="outline" onClick={() => void navigate({ to: "/tarif", search: {} })}>
            Lihat Daftar Gerai
          </Button>
        ) : null}
      </PageHeader>
      <Tabs value={tab} onValueChange={(v) => void navigate({ to: "/tarif", search: v === "gerai" ? {} : { tab: v as "permintaan" | "kebijakan" } })} className="min-w-0">
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
          <TabsList aria-label="Bagian tarif" className="w-max max-w-none min-w-full flex-nowrap md:min-w-0">
            <TabsTrigger value="gerai">Diskon Gerai</TabsTrigger>
            <TabsTrigger value="permintaan">Permintaan</TabsTrigger>
            <TabsTrigger value="kebijakan">Kebijakan Diskon</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>
      {tab === "gerai" ? <GeraiList key={reloadTick} /> : tab === "permintaan" ? <RequestList /> : <Policy />}
    </div>
  )
}
