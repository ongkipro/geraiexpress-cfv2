# 04 — Pickup Manifests, Mandatory Return Intake & Claims (`geraiexpress-cfv2`)

This contract covers physical parcel custody from counter label placement through courier handover, exception monitoring, return intake (`Meja Retur`), and carrier claims.

---

## 1. Per-Courier Pickup Queues & Signed Handover Manifests (`/kiriman?tab=pickup`)

Because every shipment uses the outlet's physical address as its upstream pickup origin:
1. **Per-Courier Consolidation:** all `ready_for_pickup` shipments group automatically by courier (`J&T Express`, `SiCepat`, `JNE`, etc.) showing parcel count, total weight, recommended vehicle (`Mobil` from 20 kg or above 25 parcels, else `Motor`), and the next Mengantar pickup slot those parcels were booked on with its parcel count and the time remaining (`Jemput Sel, 29 Des 14.00 WIB · 2 jam lagi · 3 paket`). Only a parcel that still waits for its slot counts for the next slot, a missed slot and the cut-off: a failed pickup (item 5) and a drop-off parcel do not. Groups with a missed parcel come first, then the next slot, then the parcel count. When a refresh fails the queue stays, with the time of the last answer and `Coba lagi`.
   - **Booked slot per INV:** the issue stores the slot's start as `slotAt` in `pickup_snapshot_json`, so it stays known when the shared `pickup_time_slots` row is deleted; an INV issued before that reads the row through the `time_id` of its create-order. The issue answer (counter only, not `/api/v1`) and the shipment detail carry `pickup {drop_off, slot_at}` while the INV waits. `Resi terbit` and the Pickup step on the INV page show `Jadwal jemput: Kam, 31 Des 10.00 WIB (besok)`, amber in `Resi terbit` when it is not later today: the slot is chosen at the issue, so it can be later than the quote said. An unknown slot shows nothing.
   - **Missed slot:** waiting parcels whose slot has passed are listed apart, `n paket lewat jadwal jemput`, and never hide the next slot. The app knows only that the hour has passed, not whether the courier came. The opened list, like the one of item 5, says that a new pickup cannot be booked here: make a pickup ticket at Mengantar, or bring the parcels to an agent (not for Anteraja).
   - **Drop-off:** parcels ordered as `dropOff` (from the create-order, not today's setting) show `Antar ke agen, tidak dijemput kurir` in place of the vehicle, or `n paket diantar ke agen` in a mixed group.
   - **One format:** every pickup time reads day, date, hour and `WIB` (`Sen, 28 Des 10.00 WIB`, `pickupTime` in the web app).
   - **Cut-off:** each group shows the courier's published same-day pickup cut-off until that hour (`Batas jemput hari ini: 12.00 WIB`) from the dated table in `@gx/domain/pickup` (Mengantar Help article 5502313, read 2026-12-25). When a parcel waiting for a slot today was issued after that hour it warns `Terbit setelah 12.00 WIB. Kurir mungkin baru datang hari berikutnya.`; a courier outside the table and a drop-off parcel show nothing. The cut-off is information only: it never changes the booked slot.
   An open batch whose courier has no waiting parcel left stays in the queue as `Surat Jalan belum selesai: n paket sudah dipindai` with `Lanjutkan Pindai (n)`, so a half-finished handover is never lost.
2. **Mengantar Time Reservation & Pickup Mode Grounding:**
   - Per-courier pickup capability (`scheduled_pickup` vs `drop_off_only`) is stored per outlet in `tenant_courier_prefs.pickup_mode` (no row = pickup where the courier offers it; Anteraja requires pickup).
   - **No pickup at the gerai's area (TASK-766):** a courier whose estimate carries `unsupportedPickup`, `unsupportedOriginSpx` or `unsupportedOriginSicepat` = `true` is not available for any of its services (`Tidak tersedia: kurir tidak menjemput di wilayah gerai.`), unless the gerai itself chose `Antar ke agen` for it; then it is quoted and booked as `dropOff`. One quote service answers the counter, `Cek Ongkir`, re-quote, Paket Massal, `/api/v1`, MCP and the mini-site. At issue the estimate is read again for the outlet's current area and a flagged courier is refused with `409 PICKUP_UNAVAILABLE` before an address, slot, journal row or order exists. At the counter an unpaid refusal quotes again; a paid one says not to charge again and points to the INV page. The method is never switched automatically, and an issued INV never changes. A missing or null flag or a failed estimate at issue is **unknown** and refuses nothing. Mengantar shows the flags only in the SiCepat and SPX estimate examples and does not define them; Seller Web shows them as `Pickup tidak tercover`. `dropOff` for JNE and SPX also needs Drop Off enabled on the seller account by Mengantar; no documented field tells whether it is, so an account without it is refused by Mengantar at issue: a `400` on a `dropOff` order of these two that no other rule explains says that Drop Off is probably not enabled (`DROP_OFF_REFUSED`; the provider text is not documented), and `Ekspedisi Aktif` notes it for JNE as it does for SPX.
   - For `scheduledPickup` couriers (DEC-238, Mengantar v2.0.0 `create-order` / `add-time`): every create-order carries `pickup.time_id` and `pickup.volume`. The slot is the earliest whole hour `09:00`–`18:00` WIB at least **120 min** ahead (Mengantar's own floor is 90 min), rolling to `10:00` the next day after the cut-off; for `spx` it must also fall inside an open `pickupSchedule` window from the estimate, and `JNE` and `anteraja` skip Sundays, for a new and for a reused slot (Mengantar `get-time`). `POST /time` takes `date` `MM-DD-YYYY` and `time` `HH:00` (`09:00`–`20:00`); the `_id` is kept in `pickup_time_slots` and reused for the same address while still ≥ 95 min ahead (Mengantar refuses under 90; the rest covers the lookups before the order) and not later than the slot the rule itself gives: a slot held for a courier that comes on a later day or hour never holds back one that can come sooner (Mengantar creates a new `_id` on every call, so INVs issued at the same moment share one running `POST /time`, and one `POST /address` when none is registered yet). `volume` follows the billable weight: `< 20 kg` `volumeMotor`, `< 100 kg` `volumeMobil`, else `volumeTruck`. `dropOff` sends neither field; `anteraja` never uses `dropOff`.
   - **`Jam jemput utama`** (`tenant_settings.pickup_hour`, WIB hour 10–18, `NULL` = `Secepatnya`, the rule above; owner only, audited on change, Pengaturan › Ekspedisi Aktif): a parcel takes today's preferred hour when it is still ≥ 120 min ahead (≥ 95 min for a slot already reserved) and the courier's day and the SPX windows accept it. Otherwise the rule above decides. The preference never moves a parcel to a later day; only when that rule itself lands on a later day does the parcel take the preferred hour of that day, if it is open. An issued INV keeps its slot.
   - **A slot reserved for a later day** (the Monday of JNE or Anteraja, a preferred hour) is reused only when the parcel's own courier has no allowed slot before it. A parcel that can still go today goes today, and a J&T parcel issued on Saturday evening goes on Sunday although Monday is already reserved. Quote and issue follow the same rule, and later parcels share the new slot's `time_id`.
   - **Next pickup before the sale:** the quote and the issue choose the slot with one helper (`do/gerai-vault/pickup/slot.ts`), so a card shows the slot an issue at that moment would book. The seller estimate fills it in the tenant object without another call. `Kiriman Satuan` and `Cek Ongkir` add `jemput Sen, 7 Des 10.00 WIB` to the info line when that slot is not today (WIB). For a slot today past the courier's same-day cut-off (`SAME_DAY_CUTOFF_WIB`) they add `lewat batas 12.00 WIB, mungkin tidak dijemput hari ini`; the booked slot stays the same. Otherwise today, a courier without a cut-off row and `Antar ke agen` show nothing. Two refusals of the issue are known before the sale and make the card unavailable, only while the gerai uses pickup for that courier: SPX with a schedule but no usable slot (`SPX belum membuka jadwal jemput. Coba lagi nanti.`) and Pos Indonesia without the outlet's coordinates (`Pos Indonesia butuh titik peta gerai. Pemilik bisa mengisinya di Pengaturan › Profil Gerai.`). An SPX estimate without a schedule is unknown and refuses nothing. `NO_PICKUP_SLOT` and `PICKUP_PINPOINT_REQUIRED` at issue are handled at the counter like `PICKUP_UNAVAILABLE`.
   - The outlet's Mengantar address is registered once with `PICKUP_NAME`, `PICKUP_PIC`, `PICKUP_PIC_PHONE`, `PICKUP_ADDRESS`, `PICKUP_AUTOFILL` and, when the outlet has coordinates, `pinpointData` (a changed area, street or pinpoint registers it again; a `POST /time` `404 address not found` registers it again once, or takes the one another parcel registered meanwhile; the outlet is read again after every wait of the issue, so a move during the lookups books the new place and one after them answers `409 PICKUP_CHANGED` with nothing sent; a slot the create-order refuses (`pickup.time_id is invalid`, less than 90 min, outside the open windows, a closed day) is forgotten and the next issue books a new one; a create-order `400 Pickup address not found` or `Pickup address has no area` forgets the address and its slots, so the next issue registers it again). A changed gerai name or WhatsApp number is sent to the same address with `PUT /address/{id}` when the profile is saved; if that fails, the next issue registers a new address. A **Pos Indonesia** scheduled pickup needs the pinpoint: without outlet latitude/longitude the issue is refused with `PICKUP_PINPOINT_REQUIRED` and a pointer to `Pengaturan › Profil Gerai`.
   - **Saved dropshipper (DEC-238):** a create-order `400` that names `orders[].dropShipper` clears the sender's cached dropshipper, so the next press registers it again; a `403` that is neither a Pos COD nor an access refusal turns the feature `disabled` and the next press goes without it, as does the documented `Dropshipper Feature is not enabled` of `POST /dropshippers`. A rejected key never changes that state. A newly pasted (BYOK) key clears every cached dropshipper and the state; a Partner key rotation keeps them. The owner restarts it with `Sudah Saya Aktifkan` in `Label & Privasi` (`POST /settings/masking` `{"dropshipperRetry":true}`, which saves nothing else and calls nothing).
3. **Barcode Scan-into-Sack Guard:**
   - When the courier arrives, the cashier scans each parcel's barcode into that courier's manifest.
   - The barcode of the resi, the INV and the QR on our label (its tracking link) are all accepted. Scans made while an earlier one is still being answered are queued; a refusal stays on screen, naming its parcel, while later scans of that queue succeed. These messages go once a parcel is taken out or the handover is saved, except one that came in meanwhile. Each sheet keeps its own scans, also when another one is opened meanwhile.
   - Scanning a parcel belonging to a **different courier**, a `cancelled` INV, or an INV without an AWB **blocks** with an audible error tone + red banner (`"SALAH KURIR! Paket ini milik SiCepat, bukan J&T Express."`). A counter-`unpaid` INV (DEC-220) only shows an amber warning `Belum dibayar pelanggan — tagih dulu` and may still be handed over. Without an AWB the message is the cause of spec 09 §3.2 plus `Jangan serahkan ke kurir.`, so a refused or unknown issue is never blamed on the balance.
   - Only a `ready_for_pickup` or `in_transit` INV is scanned or handed over; the second is a parcel whose pickup scan from the courier arrived before the desk finished. Every scanned INV is checked again at handover: one cancelled, delivered or returned meanwhile is named and blocks the batch until it is taken out. The unpaid warning of an open batch is read live and is frozen at handover.
4. **Courier Signature & Custody Proof:**
   - Cashier records `driver_name`, `driver_phone`, `driver_vehicle_no` (all required, spec 01 §2.4); the driver signs on screen (or the cashier photographs the signed printed Surat Jalan, uploaded as media purpose `evidence`), transitioning scanned `INV`s to `handed_to_courier` and generating the Surat Jalan PDF. The signature or photo stays viewable by the outlet from the closed batch, from the handover history (all batches, 20 per page, newest first) and from the INV page (`Surat Jalan` → `Lihat bukti serah terima`).
   - One open batch is shared by every device, so the handover sends the INVs on its screen; when they differ from the batch, or the batch is empty by now, it is refused with `409 BATCH_CHANGED`, nothing is recorded, and the list is loaded again without the old signature and photo.
   - A batch that is closed already (another device, or a handover whose answer was lost) refuses a scan, `Keluarkan` and the handover with `409 BATCH_CLOSED`. The screen then shows the closed sheet with its driver, time and proof. A refused scan stays above it, naming its parcel, because it added nothing to the sheet.
   - While the batch is open, `Cetak untuk Ditandatangani` prints the same sheet for signing on paper: it shows the print time marked `sebelum serah terima`, blank driver fields and a blank `Waktu serah`, never a handover time. A signature or photo counts only for the parcels listed when it was made: adding or removing one asks for it again.
5. **Failed pickup (`Penjemputan gagal`):** a parcel still waiting at the gerai whose newest courier event is `PICKUP FAILED` or `PICKUP_FAILED_API` carries `pickup_failed_at`. The shipment list shows the chip `Penjemputan gagal · <waktu>`; the queue shows one line per courier, `n paket gagal dijemput`, which opens those parcels in place, so the count always equals its list. The shipment status stays `ready_for_pickup` (DEC-261). A newer courier event, a handover or a cancellation clears it. When polled, the newest scan takes the order's own status, so `PICKUP FAILED` is recognised for every courier; a changed order status without a new scan is not, nor is `PICKUP_FAILED_API` from a courier that sends only its own scan codes (the webhook sends both). No report is no proof that the courier came.
6. **Branch Drop-Off Fallback:** if a courier misses pickup, the cashier can mark the batch `Diantar Sendiri ke Agen` (not offered for Anteraja, which has no agent drop-off), confirmed in place (`n paket dicatat sudah diantar ke agen?`) because it closes the whole batch; the reminder to choose an agent in the gerai's own subdistrict (`kecamatan`) stands beside the button, before it is pressed.
7. **Cancelled by the courier after issue:** the INV leaves the queue, and its label is refused (`CANCELLED`) and left out of batch printing; `Bukti Kirim` of a paid INV stays printable. The INV page names the next step: void the payment, return the money and cancel (owner; a Kasir is told to ask the owner), or, once the parcel is with the courier, ask for it back, ask about the shipping cost through `Buat Tiket` and receive it at `Meja Retur`. In that last state the INV is never cancelled here.
8. **`Paket Masih di Gerai`:** the courier signed for the batch but left one parcel. On the INV page the owner takes that INV back out of the handover with a reason of 5–200 characters, confirmed in place (`POST /shipments/:slug/still-here`; a Kasir gets `403`).
   - Only while the handover stands and Mengantar still reports `ready_for_pickup`. Any other status, or a courier report in the history that moves no status (a transit scan such as `ON PROCESS`, or a loss such as `MISSING`: only the courier that has a parcel can lose it), is refused with `COURIER_HAS_IT`; an INV that is not handed over with `NOT_HANDED`; a stored webhook about this parcel that is not applied yet with `COURIER_NEWS_PENDING` (try again in a moment). The first record to land wins (spec 01 §3.2).
   - The INV is `ready_for_pickup` again: it returns to the queue, can be scanned into a new manifest and can be cancelled. Mengantar is not called and the booked slot does not change.
   - The old sheet stays what the courier signed: signature, line and total remain. The line, on screen and on a reprint, says `dibatalkan dari serah terima`, and the total names how many. The public tracking page shows neither the handover nor its undo. Audited as `pickup.handover_undone {slug, batchId, reason}`.

---

## 2. Mandatory Outlet Return Intake (`Meja Retur` — `/kiriman?tab=retur`)

Under `ADR-0005`, failed deliveries (`RTS`) return to the outlet's address — even when the printed sender was masked as a dropshipper's store. GeraiExpress never sets another return address. Exception: when the owner turns on a separate return address for the pickup address in Seller Web, JNE, SiCepat, SAP and SPX Express return parcels there instead; `Pengaturan › Mengantar` reads the setting live (`GET /settings/mengantar/return-address`, owner only) and warns. Per INV, a polled order's `isReturnAddressDifferent` is kept as one boolean (spec 01 §2.4); on the return leg of those four couriers Detail Kiriman then says `Retur paket ini dikirim ke alamat retur terpisah, bukan ke gerai.` Intake stays possible.

- **`Kembalikan Retur ke Gerai`** in that warning switches it off (`POST /settings/mengantar/return-address/off`, owner only, no body, 3 per minute): `PUT /address/{id}` for the default outlet's registered address with only `isReturnDifferentFromPickup: false`, audited as `mengantar.return_address_off`. It applies to orders created afterwards; an INV already issued keeps the address it was created with. A restricted seller has no such orders: `409 KEY_REJECTED`, nothing is sent (spec 09 §3.2). An unknown outcome is read back; when that fails too, the owner sees `Belum bisa diubah. Coba lagi.` and the audit row says `unknown`. The refusal `PICKUP_RETURN_ADDRESS` names this button.
- **Desk banner:** `GET /returns/elsewhere` (owner and Kasir, one boolean, read apart from the desk list) is true only while a return of JNE, SiCepat, SAP or SPX is on its way, and either the live setting is on (kept 10 minutes in object memory, a failed read included) or the audit row above is younger than 60 days. A failed read shows no banner. It is about the gerai, not about one INV.
- **Limits:** a switch-off made in Seller Web is not known here, so the banner then ends at once although older parcels may still go to the other address. The app never sets another return address.

The desk lists each return as `Pengirim → Penerima`; a masked INV shows only its printed sender there.

1. **Step 1 — Scan Arriving Return:** cashier scans the returned AWB (or `INV` slug printed on the label) → records physical box condition (`Baik | Penyok/Rusak | Terbuka`) + 1 R2 evidence photo (required unless `Baik`) → status becomes `rts_at_gerai`. No condition is preselected, also not for the next parcel; the scanner's Enter moves to the condition choice and never saves. `Penyok/Rusak` and `Terbuka` tell the desk to film before touching the box, because Mengantar asks an unboxing video for a damage claim.
   - **`Ubah Kondisi`:** until handback, condition, photo and note can be corrected (`POST /returns/:slug/condition`, audited as `return.condition_changed` with the old and new condition). A photo already stored satisfies the photo rule. It is refused (`CLAIM_EXISTS`) once a claim or a `damaged` ticket rests on the recorded condition.
   - Parcels on their way back are listed 20 per page, oldest courier event first, with the full count in the heading. A finished return (next line) is marked `Kurir: sudah diantar kembali` for the owner and the Kasir.
   - **`Diterima di Alamat Retur Lain`:** a return Mengantar reports as finished (`provider_returned`, or category `RTS` for a courier that ends a return with it, until a later event names another status: spec 01 §3) that never came here leaves that list when the owner records it with a reason of 5–200 characters (`POST /returns/:slug/elsewhere`; a Kasir gets `403`). A return still in transit is refused (`RETURN_NOT_FINISHED`), and so is one already received. It only hides the row: status, custody and claims stay, and scanning the parcel at Meja Retur later still works. The INV page shows when it was closed; before that it says `Terima paket di Meja Retur.` for a finished return, unless that goes to a separate return address. Audited as `return.closed_elsewhere {slug, reason}`.
2. **Step 2 — Unmask True Sender & Send 4-Digit Pickup OTP:**
   - System reveals `true_sender_json` (audit-logged as `true_sender_reveal`, ADR-0005) (the real walk-in sender or reseller who dropped the parcel) and generates a **4-digit pickup code (`Kode Ambil`)**.
   - 1-click WhatsApp button sends a pre-filled Indonesian notice with `INV`, AWB, parcel condition, storage deadline, and the 4-digit pickup code. The deadline is a day and ends at midnight WIB: from then on the notice asks to come soon and names no date, and the row shows `Lewat batas simpan`.
3. **Step 3 — Verified Counter Handback:**
   - When the sender/reseller visits the outlet, cashier verifies the 4-digit code (or ID + signature override) → status closes cleanly at `rts_returned_to_sender`.
   - The INV page keeps the record in its `Retur` card: receipt time, condition, note, photo, and the handback time with `Kode Ambil` or the reason it was handed over without one.
   - If condition was `Penyok/Rusak`, POS immediately offers **`Ajukan Klaim Retur Rusak`** before the courier's filing deadline expires.

---

## 3. Proactive Exception Buckets & Claim Countdown Assistant (`/kiriman?tab=kendala`)

1. **Six Live Operational Sub-Filters:**
   - `Tidak Bergerak` (`48 jam–4 hari`, `5–14 hari`, `15–30 hari`, `>30 hari` without a courier scan of any category; before the
     first scan after a handover the time runs from the handover, and the row says `Diserahkan ke kurir`),
   - `Gagal Antar / Butuh Instruksi` (`DELIVERY PROBLEM` / `undelivery_hold`), with the courier's newest failed-delivery
     sentence and its time (`courier_note`, from the stored history; never an older transit sentence, never a live call).
     It is labelled `Keterangan kurir`, not a reason: the API promises none, and a webhook event carries no text.
     Each row estimates how long the courier still waits for an instruction (`HOLD_WINDOWS`, Mengantar Help
     [`5502313`](https://help.mengantar.com/id/articles/5502313), read 2026-12-25), from the first stored failure in WIB:
     JNE 7 days Monday to Saturday; SiCepat, SAP, J&T, Lion, Anteraja and Pos 7 days; iDexpress 6. The chip says
     `Perkiraan batas instruksi: 28 Des`, sorts the list, and after that day says `Mungkin sudah diproses retur`. SPX has no
     date (`SPX menahan 5 hari setelah gagal ketiga, atau sejak penerima menolak.`). It blocks nothing. A parcel the
     courier reports lost is not here but in `Bisa Klaim`.
   - `Selisih Berat / Cordest` (INVs with an unresolved Mengantar adjustment invoice, with the outlet's recorded and billed weight and, for the owner, the adjustment amount; the courier's own weight is not reported by Mengantar and is never shown; no counter scale photo is captured),
   - `Bisa Klaim` (open claim work only): a parcel the courier reports lost (spec 01 §3), a damaged or opened return, or
     a claim opened by hand. A `rejected` claim closes only its own kind, so a rejected `rusak` never hides a later
     `hilang`. A `paid` claim settles the INV, because Mengantar's refund names the resi and never the kind; a draft of
     another kind that was never sent then becomes `expired`. A `damaged` ticket that is `Approved` or `Disapproved`
     closes the INV too. An appeal brings it back. An
     expired claim stays, because Mengantar still accepts a late one, until the owner presses `Tutup, Tidak Diklaim`: the
     claim of that kind becomes `rejected` with the note `Tidak diklaim` and the audit row `claim.close` (`POST
     /shipments/:slug/claim/close`). It is offered once every open kind is certainly late, or, for a window the app
     never refuses (`Mungkin sudah lewat` for working days or a JNE return), from midnight WIB after its last day: such a
     row would otherwise stay in the list and in the Beranda count for good. A courier without a published window has no date at all: there the
     button comes 30 days after the last news. When Mengantar already refunded the claim, closing records it as `paid`, without the note `Tidak diklaim`. J&T `isi_kurang` waits for its 30 days, because until then the claim can
     still be on time. A `damaged` ticket sent later opens the claim again. An opened return (`terbuka`) offers
     `Isi Kurang` and `Rusak`, each with its own countdown; a damaged one (`penyok_rusak`) offers `rusak`. A claim that
     is already filed comes first, also when the condition was corrected afterwards.
     Beranda `Klaim belum diajukan` counts the rows with no claim or a draft, no `damaged` ticket and a window that is
     not certainly closed; `perlu=ajukan` lists exactly those. Bucket count and tab badge use the same predicate. A new case that nobody filed raises the bell item `claim_waiting` (visual 11 §2); it goes once Beranda counts none. Rows to file come first by their nearest deadline (an unknown one last), then sent claims, then certainly late ones; the limit of 200 rows cuts after that order. When the last ticket read failed, one line says when the ticket states were read, or that they could not be read yet: always in `Bisa Klaim`, where a claim already sent may stand without its ticket, elsewhere only when a row shows a ticket.
   - `Status Bertentangan` (`provider_status_conflict`, spec 01 §3: e.g. Mengantar reports `delivered` after the outlet
     verified a handback; the outlet's custody status stays, each row names both (`Mengantar: … · Gerai: …`), the owner
     checks with the courier and records a note; a resolved item returns when Mengantar reports a different contradicting
     status).
   - `Perlu Tindakan`: not issued or an outcome that is still unknown (the row names that state in place of the last
     scan); paid at the counter while the INV is still a draft
     (`Sudah dibayar, resi belum terbit`, except rows of a Paket Massal batch that is `ready` or `dispatching`; such a draft
     is also in `Semua` and in search); or cancelled by the courier after the handover, until the parcel is scanned at
     Meja Retur. Beranda `Kiriman perlu tindakan` counts with the same predicate (`NEEDS_ACTION_WHERE`).
     An issued INV the **courier** cancelled before any handover is listed while
     Mengantar still has the order. It leaves when our own cancellation finishes, when the parcel is handed
     over (our cancellation is refused from then on and the row above takes its place), or when Mengantar finally refuses to delete the order
     (`NOT_DELETED`) after the courier's cancellation was known: then only a ticket helps and Detail Kiriman says so. The
     courier repeating its cancellation does not bring it back. Nothing is deleted automatically. Every row and Detail Kiriman ask for the
     cancellation only while it holds. Only the owner reads that a Non-COD shipping cost returns to the Mengantar
     balance after the deletion; no amount.
2. **Per-Courier Claim Deadlines (Grounded in Mengantar Help `5207011 / 8140017`):**
   - Tracks exact filing windows per courier and claim kind (`rusak`, `hilang`, `isi_kurang`), encoded as data in `@gx/domain/claims` from Mengantar Help article 8140017 (updated 2026-11-05) — e.g. J&T lost `3×24h` from the lost status, damage `5 days` from the last status; SiCepat lost `14 days`; SAP lost `60 days` from pickup. A courier without a published window shows `Batas tidak diketahui` (never a guessed deadline).
   - **The app refuses only what is certainly late.** A calendar window refuses a new claim (`409 CLAIM_EXPIRED`) and expires a draft, from midnight WIB after the shown date: Mengantar gives its claim deadlines as dates, so that whole day is still on time (`Mungkin sudah lewat` with `Hari ini hari terakhir. Ajukan sekarang.` once the hour has passed). A working-day window skips the courier's weekend in WIB (SiCepat Sunday; iDexpress Saturday and Sunday) but no public holidays, so a passed date only warns (`Mungkin sudah lewat`). There is no holiday table.
   - **Delivered and returned have their own days.** SPX `rusak` and `isi_kurang`, and JNE `isi_kurang`: 7 days after delivery, 14 after the return. J&T `isi_kurang` mixes two cases: 14 or 7 days are shown with the note `Isi kosong atau kurang di J&T: sampai 30 hari`, and only 30 days refuse. SPX, iDexpress, Anteraja and Lion count from the finished return (spec 01 §3); while it is only in progress the deadline is unknown (`Batas dihitung setelah paket berstatus kembali.`) and never expired. A delivery or a finished return that a later courier status took back starts no window; the next one does. SiCepat, SAP and J&T count from the reported end of the return (`provider_returned`); while it is only in progress their date runs from its start, can be too early, and only warns (J&T `isi_kurang` keeps its 30 days before the row may be closed). JNE has no reliable end, so its 14 days run from the first `RTS` and only warn.
   - **A deadline starts from an event that happened, never from a stand-in.** Without a delivery or return, `isi_kurang` has no date; without a loss report, a `lost`-anchored `hilang` has none (`Batas tidak diketahui`): a parcel that merely stopped moving is never refused. The last status is the newest courier event, also one without a mapped status once the parcel moved (an unmapped event alone shows movement only as a transit category or a loss report, so `PICKUP_FAILED_API` and booking codes do not); a missing pickup event is replaced by the first event that is only possible after it, never by the issue date. While the courier reports nothing beyond the wait for pickup there is no last status either, so `rusak` and every Pos claim then have no date. The owner may still give such a claim up (`Tutup, Tidak Diklaim`) after its longest window has passed without a new status.
   - The deadline of an unsubmitted claim (`draft`, `expired`) is worked out again on every read and in the daily sweep, because a later courier event can move it; an expired one can become a draft again. It is frozen once the claim is submitted.
   - `submitted` records a ticket that was already sent, so it is allowed from `draft` and `expired` whatever the deadline. `approved` without a ticket has the owner action `Tandai Sudah Dibayar`; it changes no balance, and without `paid_invoice_id` it reads `Dibayar (dicatat pemilik)`. A claim refund pays one claim of the INV, also a `draft` or `expired` one, and goes first to a claim the owner marked paid; one that came before the claim was written down pays it when it is opened, also after the window, or when the owner closes it. With no other claim on the INV it also pays one that was rejected or given up. After that the INV is settled: a second refund pays no other claim, and opening another kind or marking another claim paid answers `409 CLAIM_SETTLED`.
   - Displays color-coded countdown badges (`Bisa Klaim — sisa 18 jam` / `Kedaluwarsa`) and bundles the INV facts, counter weight, uploaded claim evidence and the `Meja Retur` photo into a ready-to-submit claim packet for the owner's Mengantar claim ticket (§4). `Ajukan Klaim` takes an optional note and up to 5 photos; `Paket klaim`, open by itself from the saved draft until the claim is marked as sent, shows the packet as Indonesian text with `Salin Paket Klaim` and signed photo links (10 minutes). It never names the sender. It carries the weight the order was made with (the quote's provider kilograms), the declared goods value of a Non-COD parcel or the goods value and COD total of a COD one, and for `rusak` the line `Video unboxing: dilampirkan pada tiket`. A draft past its shown date is only perhaps late, so the text says `(perkiraan)` after that date and the ticket form gives no late warning; an `expired` one keeps the warning. The damage form asks to report within 3 days with an unboxing video (Mengantar Help `6046101`); the stored deadline does not change.
   - **A claim follows its ticket.** The newest claim of an INV without a paid claim takes its state from the INV's `damaged` ticket:
     `Approved` → `approved`, `Disapproved` → `rejected`, anything else → `submitted` (also from `expired`, and from
     `rejected` on an appeal). `submitted_at` is the ticket's creation time when still empty. One idempotent pass over the
     mirror (`syncClaimsFromTickets`) runs before drafts expire, after every ticket read or reply, after a draft is
     opened and before a finance sync applies refunds; each move is audited as `claim.move` by the system. A manual move
     then answers `409 CLAIM_FOLLOWS_TICKET`; it stays only for claims filed outside the API.
   - `Siapkan Klaim ke Mengantar` (owner only; claim `draft` or `expired`; the INV has no `damaged` ticket) reads the packet again and opens `Buat Tiket` filled in: type `damaged`, `packageReceived` from the kind (`hilang` → `not_received`, `rusak` / `isi_kurang` → `received`), the claim text, and the evidence photos uploaded as `bukti-1.jpg` …. Everything stays editable and nothing is sent before `Kirim ke Mengantar`; the photos themselves do reach Mengantar's server when the sheet opens, and the sheet says so. The `Foto bukti` line counts the photos really attached until the owner edits the text. A late claim shows the deadline warning and may continue. A Kasir reads the packet with `Klaim dikirim pemilik gerai.`
   - Evidence photos over 2 MB or not JPG/PNG are reduced in the browser before upload (`lib/prepare-image.ts`: longest side 2,560 px, JPG, under 2 MB), here, in Meja Retur, in tickets and for the signed Surat Jalan.
3. **Weight Appeal (`Banding selisih berat`, Mengantar Help [`14715375`](https://help.mengantar.com/id/articles/14715375-cara-mengajukan-banding-selisih-berat-paket-di-mengantar), updated 2026-12-16, read 2026-12-25):**
   - An appeal goes through **Mengantar Live Chat**, not a ticket: the ticket API has no weight type. The app sends nothing and records no appeal; Mengantar and the courier decide, and the copy promises no approval and no money back.
   - Deadlines are data in `@gx/domain/claims` (`WEIGHT_APPEAL_RULES`), the one source for this screen, `/bantuan` and `/panduan#banding-berat`. The date is a WIB calendar day in the month after the anchor's month and is itself still on time:

     | Courier | Last day | Counted from the month of |
     |---|---|---|
     | JNE, SiCepat, SAP | 10th | order created |
     | J&T | 5th | order created |
     | iDexpress, Lion Parcel | 5th | first `delivered` or finished return (spec 01 §3) |
     | SPX | 5th | first `delivered` (Mengantar does not bill returned SPX parcels) |
     | Anteraja, Pos Indonesia, any other | — | `Batas tidak diketahui` (no date in the article; Pos Indonesia has its own report-at-once rule) |

     "Order created" is the successful `create_order` in `dispatch_journal`, not `issued_at`: an order held for balance gets its resi later, maybe in the next month. A courier that counts from a final status shows `Batas dihitung setelah paket berstatus …` until Mengantar reports that status (a parcel already back at the desk is not enough); for SPX the panel adds that a returned parcel gets no date.
   - `GET /exceptions?bucket=selisih_berat` returns `weight_appeal` per row (`null` in other buckets). `Ajukan Banding` unfolds in the row: ready-to-paste text (resi, courier, the two gerai weights, no amount), `Salin Pesan`, a link to the guide, and the article with its read date. After the deadline the panel stays available, because Mengantar still accepts an attempt without promising to process it.
   - The scale photo stays on the gerai's own phone or computer; the app neither captures nor stores one.

## 4. Mengantar Tickets & Claims (`Tiket` — `/tiket`, DEC-275, TASK-745)

Source: Mengantar Public API docs 2.3.2 (Ticket section, read 2026-12-24; snapshot in the companion docs repo). Tickets
are Mengantar's own complaint and claim records, answered by Mengantar CS and the courier; GeraiExpress raises, follows
and replies to them with the gerai's own seller key and never decides a claim.

### 4.1 Scope and roles

| Action | `gerai_admin` | `cashier` | `super_admin` |
|---|---|---|---|
| List, open a ticket and read its conversation | yes | yes | no (counts only, §4.6) |
| Create a shipment ticket (`type=order`) for an INV of this gerai | yes | yes | never |
| Create a claim (`rts`, `damaged`) | yes | no (`403`) | never |
| Reply (also an appeal), upload an attachment | yes | yes | never |
| See `claimAmount` | yes | stripped on the server (`projectFor`) | no |

Not in scope: closing, reopening and Report/Prioritize (dashboard-only on Mengantar), tickets of orders GeraiExpress did
not create (they still appear in the list when Mengantar returns them; they link to no INV).

### 4.2 Data (tenant object, migration `0027_mengantar_tickets`)

`mengantar_tickets` mirrors the ticket **header** only; the conversation is never stored (it is read live on open, so
message text and attachment links never persist in GeraiExpress).

| Column | Rule |
|---|---|
| `ticket_id` TEXT PK | Mengantar `ticketId` |
| `type` | `order` \| `rts` \| `damaged` |
| `courier`, `tracking_id`, `order_id` | as returned |
| `shipment_slug` TEXT NULL | INV whose `awb_number` = `tracking_id` (resolved at upsert; `NULL` when none) |
| `category`, `priority`, `status`, `claim_result`, `priority_progress` | as returned (`NULL` where the docs allow) |
| `claim_amount_idr` INTEGER NULL | `claimAmount`; `NULL` ≠ `0` |
| `is_prioritized`, `is_force_closed`, `is_past_deadline` | 0/1 |
| `last_reply_from` NULL, `last_reply_at`, `created_at`, `updated_at` | ms since epoch (`NULL` kept) |
| `seen_at` INTEGER NULL | last time a member opened the ticket after `last_reply_at` (drives `Perlu Dibalas` unread dot) |
| `handled_at` INTEGER NULL (migration `0029_ways_out`) | the time of the answer a member marked `Tidak Perlu Dibalas` (§4.4) |

`audit_logs` (tenant object) records who wrote a message sent from GeraiExpress: `ticket.create {ticketId, slug, type, at}`
and `ticket.reply {ticketId, at}` with the member id, where `at` is Mengantar's `createdAt` of the message; never its text
or links. `ticket.handled {ticketId, handled}` records `Tidak Perlu Dibalas` and its undo. One row per message: a refusal and an uncertain reply write none, a reply or a new ticket confirmed by read-back does.

`ticket_sync` (single row): `last_sync_at` (the gate; not stamped while no key is stored), `last_ok_at` (the last walk that read everything; a paused one does not set it), `mark` (the
newest `updatedAt` read; a new walk clamps it to `now − 175 days`, inside Mengantar's 6-month range), `cursor` and
`walk_max` (a paused walk), `first_walk_done` (no `ticket_replied` burst on the first 90-day walk), `state`
(`ok` \| `key_missing` \| `forbidden` \| `failed`). Indexes: `(status, updated_at DESC)`, `(shipment_slug)`.

### 4.3 Sync (light by construction)

1. **On read, at most every 5 minutes per gerai** (the docs' limit): `GET /tickets` and the workspace badge read the
   mirror; when `last_sync_at` is older than 5 minutes the list request runs one incremental walk first: `GET /ticket`
   with `updatedFrom = mark`, `sort=updatedAt`, `asc=1`, `size=100`, at most **5 pages per walk** (the `cursor` is kept
   and the next walk continues it). The first walk starts at `now − 90 days`. A row whose `updatedAt` did not change is
   skipped, and so is a header older than the stored one. `Perbarui` (manual) uses the same gate and says when the next refresh is possible.
2. **Background, only while needed:** timer `ticket_sync` every **30 minutes** while the mirror holds at least one
   ticket that Mengantar has not finished (§4.4; one marked `Tidak Perlu Dibalas` still counts, so its next answer is found), or a `Closed` one that is not locked and whose last message is ours and at
   most 7 days old; otherwise no timer, no upstream call. After the first walk, a ticket that moves to `Replied`, or gets
   another answer while `Replied`, adds one notification `ticket_replied` (`Tiket <ticketId> perlu dibalas`, link
   `/tiket/<ticketId>`), and a claim decision adds one `claim_decided` for the owner (`Klaim <ticketId> disetujui` or
   `ditolak`). Neither is added for the member who reads it live; a decision a Kasir reads first still reaches the owner.
3. **No summary endpoint call:** tab counts are SQL over the mirror.
4. Upstream failure never empties the mirror: the list is served with `syncState` and its age. While a walk is paused the answer has `partial: true` and Tiket says that newer tickets are still loading.

### 4.4 API (`/api/app`, tenant from the session only)

| Route | Auth | Body / query → answer |
|---|---|---|
| `GET /tickets` | member | `tab=perlu_dibalas\|diproses\|selesai\|semua` (default `perlu_dibalas` when it has rows, else `semua`), `type=order\|klaim\|klaim_ditolak` (the last: claims with `Disapproved`; an unknown value is ignored), `q` (INV, resi or ticket number), `page` → `{ items: TicketRow[], counts: { perlu_dibalas, diproses, selesai, semua }, page, pages, syncedAt, syncState, partial }` |
| `POST /tickets/sync` | member | → same as `GET` (`409 TICKET_SYNC_TOO_SOON` with `retryAt` inside the 5-minute window) |
| `GET /tickets/:ticketId` | member | live detail → `{ ticket: TicketRow, messages: [{ from, senderName, message, attachments[], createdAt, author }], deadlines: { returnClaim, lostClaim, damagedClaim }, canReply, packageReceived: boolean\|null, environment }`; `author` = `{ label, isMe }` on a gerai message (`Anda`, `Gerai · <active member>`, `Gerai · Anggota lama`, else `Gerai · <senderName>`), never a user id; upserts the header and sets `seen_at` |
| `POST /tickets` | member (claims admin only) | `{ slug, type, category?, priority?, packageReceived?, message, attachments? }`; courier and resi come from the INV (never the body) → `{ ticket: TicketRow, warning: string\|null, existing, messageSent }` |
| `POST /tickets/:ticketId/reply` | member | `{ message, attachments? }` → `{ ticket: TicketRow }` |
| `POST /tickets/:ticketId/handled` | member | `{ handled: boolean, answerAt }` → `{ ticket: TicketRow }`; `answerAt` = the `lastReplyAt ?? updatedAt` on the member's screen. Local only, no upstream call. `409 TICKET_NEWER_ANSWER` when another answer is stored, `409 TICKET_NOT_WAITING` when the ticket is not `Replied` |
| `POST /tickets/attachments` | member | `multipart/form-data`, one `file` → `{ url, fileName, fileType, size }` (forwarded to Mengantar, never stored in R2) |
| `GET /shipments/:slug/tickets` | member | mirror rows of that INV → `{ items: TicketRow[], canCreate: { order, rts, damaged }, hints: { order?, damaged? } }` |

`TicketRow` = `{ ticketId, type, courier, trackingId, slug, category, priority, status, claimResult, claimAmountIdr
(owner only), isPrioritized, priorityProgress, isForceClosed, isPastDeadline, lastReplyFrom, lastReplyAt, createdAt,
updatedAt, unread, handled }`. Tabs: `perlu_dibalas` = `Replied` without `Tidak Perlu Dibalas`; `diproses` = `Open` or `Pending`, or a claim
that is still undecided and `Closed` or marked `Tidak Perlu Dibalas`; `selesai` = every other `Closed` or marked ticket. A reply on a ticket whose order is DELIVERED comes back
`Closed` at once, claims included, so a claim is undecided while `isForceClosed` is false and `claimResult` is `Pending`,
`Checking`, `Waiting` or `Appeal`. A marked claim is undecided while it is not locked and neither `Approved` nor `Disapproved`,
also without a `claimResult`. Beranda `claimsOpen` counts the claims in `diproses`.
Order: `perlu_dibalas` by `last_reply_at` ascending (longest wait for the gerai's answer first); the other tabs by
`updated_at` descending. Tab counts are over the whole mirror and ignore `type` and `q`.
Workspace `badges.tiket` = count of the `perlu_dibalas` rows.

**`Tidak Perlu Dibalas`** (owner and Kasir): an answer that asks for nothing leaves `Perlu Dibalas` without a reply. The
button stands under the newest message with `Hanya di GeraiExpress. Status di Mengantar tidak berubah.`, and
`Kembalikan ke Perlu Dibalas` undoes it. `handled_at` holds the time of the answer that was seen, so a newer answer
brings the ticket back by itself. One SQL predicate (`TICKET_NEEDS_REPLY_SQL`) decides the tab, the badge, Beranda and
the Super Admin counts. For `Hapus Data Pribadi` a marked claim ticket still counts as open.

`hints` warn from the local status and never block (Mengantar decides). `damaged` (owner): the parcel is not delivered,
returned or lost. `order`: a returned parcel without an `rts` ticket whose courier is not JNE, SiCepat, iDexpress or SPX,
because Mengantar approves such a return claim at once only while the order has no shipment ticket; a Kasir is told to ask
the owner first.

Validation before the upstream call (Indonesian field errors): message 30–2,000 characters on create, 5–2,000 on
reply (trimmed); at most 9 attachments; `category` required for `order` (6 sendable codes); `packageReceived` required
for claims; photo JPG/JPEG/PNG ≤ 2 MB, video MP4/MOV ≤ 10 MB.

### 4.5 Provider outcomes

- Create is safe to retry (one ticket per resi and type); a lost answer re-reads `GET /ticket?trackingId&type` before
  any retry. `TICKET_ALREADY_EXISTS` opens the existing ticket. Mengantar adds nothing to
  it, so when the message is not in its conversation (`messageSent: false`, also after a read-back) the client keeps it
  as that ticket's reply draft and says it was not sent (attachments must be added again). `REQUEST_IN_PROGRESS` → one
  retry after 3 s.
- Reply is **not** idempotent: a lost answer re-reads the detail and shows `Balasan belum pasti terkirim — periksa
  percakapan` instead of resending.
- Every rejection code maps to one Indonesian sentence (no English provider text reaches the operator); the provider
  `message` is logged redacted, never the keyed URL. `403 Not allowed` → `API Key Mengantar tidak mengizinkan tiket`.
  The upload limit (20 per minute, 200 per 24 hours) says when to try again, from `Retry-After`.
- A claim past its deadline is accepted with `warning` → shown as `Diajukan setelah batas waktu kurir; Mengantar bisa
  menolak.` Later openings show it only when the ticket was made after the WIB day of the latest deadline that fits;
  `isPastDeadline` also turns true for a claim filed in time, so it is not used.

### 4.6 Super Admin

Detail Gerai shows the mirror counts (`Perlu Dibalas`, `Diproses`, `Selesai`, `Klaim diproses` = the Beranda count of
undecided claims) and the sync state (`syncState`, `syncedAt`, `oldestWaitingAt` = oldest `perlu_dibalas`) from
`GET /api/owner/gerai/:slug/tickets`. `key_missing` follows the stored key itself, not what the last walk found: without
open tickets nothing walks until the gerai opens Tiket, also when its key is back. A mirror that was never read shows
dashes, not 0. No upstream call, no messages, no amounts; the read is audited (`tenant.ticket_counts.read`) like
every cross-tenant read.

`Pengawasan › Kondisi per Gerai` shows the same `Perlu Dibalas` count for every active gerai with the time of its last
read, on request only; a mirror that was never read shows a dash. Replies stay with the gerai.

### 4.7 Relation to `Kendala & Klaim` (§3)

§3 keeps its buckets and countdowns. Each bucket row whose INV has an AWB gets `Buat Tiket` (opens the create sheet with
the INV and a suggested type: `Tidak Bergerak` → `order`/`StuckProgress`, `Gagal Antar` → `order`/`RequestRedelivery`,
`Bisa Klaim` → `damaged`); the local claim packet opens as a filled-in claim ticket (§3.2) and can still be copied for
cases outside the API. In the create sheet a type that already has a ticket shows `Buka tiket`. The rows of
`GET /exceptions` and `GET /returns` carry `tickets: [{ ticketId, type, status }]`: when a ticket of the suggested type
exists, `Buat Tiket` becomes `Lihat Tiket · <status>`. A damaged return at `Meja Retur` links to `Bisa Klaim` (or to its
`damaged` ticket) for owner and Kasir; the owner is also offered a return claim (`rts`) on a COD parcel outside SPX that
has none, the only case where Mengantar returns the fee.
