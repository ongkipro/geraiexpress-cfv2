# TASK-907: disposition of the independent review

Range: the own copy of the areas (control migration `0037`, cron, search) and the in-place results of Cek Resi and `/cek-ongkir`.
Implementer: Claude. Reviewer: Gemini Neon High through `ai-ask review claude`. Not in the packets: the SEO corrections (R1) and the logo (TASK-908).

| Round | Verdict | Answer |
|---|---|---|
| R1 | REQUEST_CHANGES, 11 findings | F1, F2, F4, F5, F6, F8 and F11 fixed. F3 was already handled (the script was missing from the packet). F7, F9 and F10 refused; the reviewer accepted the three refusals in R2. |
| R2 | REQUEST_CHANGES, 2 findings | Both fixed as proposed: a kecamatan without rows sends the search to Mengantar; a doubled line removed. |

- R2 F1, taken back after the first run on staging (2027-01-02): 5 of 60 kecamatan had no rows, because Mengantar spells them differently or
  still counts them to an older kecamatan. Their kelurahan in the same kota are stored now; what then still has no rows is unknown to
  Mengantar, and a search that asks again would only be slow. It is read again the next day instead of after 7 days.
- R1 F2 changed the design: Paket Massal and registration decide without a person, so they never read the copy.
- After R2, not read by the reviewer: `loket.js` went back to its released state because the shared code broke its size limit, and
  `/lacak` got its own small script (`LACAK_SCRIPT`). Masked parcels still load the whole page; `e2e/situs.spec.ts` covers it.
- After the reviews (2027-01-02), not read by the reviewer: a third read per kecamatan that found nothing (first four letters with the kota), for names Mengantar writes apart.
