(() => {
  const d = document, w = window
  const c = (t, k) => { const e = d.createElement(t); if (k) e.className = k; return e }
  const sa = (e, k, v) => e.setAttribute(k, v)
  const qa = (s, r = d) => [...r.querySelectorAll(s)]
  const q = (s, r = d) => r.querySelector(s)
  const on = (e, t, f, o) => e.addEventListener(t, f, o)
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches
  const pd = (t) => new DOMParser().parseFromString(t, "text/html")
  const css = (k, s) => { if (!q("style[" + k + "]")) { const e = c("style"); sa(e, k, ""); e.textContent = s; d.head.append(e) } }
  const pull = (t, a, b, k) => { const i = t.indexOf(a), j = t.indexOf(b); if (i >= 0 && j > i) css(k, t.slice(i + a.length, j)) }
  const post = (u, f, s) => fetch(u, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(new FormData(f)), signal: s })
  const mkE = (m, h, l) => {
    const p = c("p", "err"); sa(p, "role", "alert"); p.textContent = m
    const wp = c("p", "way-out"), a = c("a"); a.href = h; a.textContent = l; wp.append(a)
    return [p, wp]
  }
  const msk = (r, nd) => r.headers.get("x-gx-masked") === "1" || nd.documentElement.hasAttribute("data-masked") || ((q(".bname", nd) || {}).textContent === "Cek Resi" && !q("#lokasi", nd))

  const ac = (bx) => {
    if (!bx || bx.dataset.ac) return; bx.dataset.ac = "1"
    const id = q("#" + bx.dataset.area + "Id"), lb = q("#" + bx.dataset.area + "Label"), ls = c("ul", "ac")
    ls.hidden = true; sa(ls, "role", "listbox"); sa(bx, "role", "combobox"); sa(bx, "aria-autocomplete", "list"); sa(bx, "aria-expanded", "false"); bx.after(ls)
    let tm, gn = 0, hl = -1, bs = []
    const hd = () => { ls.hidden = true; sa(bx, "aria-expanded", "false"); hl = -1 }
    const mk = (n) => { hl = n; bs.forEach((b, i) => { b.classList.toggle("hl", i === hl); if (i === hl) b.scrollIntoView({ block: "nearest" }) }) }
    const mg = (s) => { ls.replaceChildren(Object.assign(c("li", "ac-msg"), { textContent: s })); bs = []; ls.hidden = false; sa(bx, "aria-expanded", "true") }
    on(bx, "input", () => {
      id.value = lb.value = ""; clearTimeout(tm); const qv = bx.value.trim(), g = ++gn; if (qv.length < 3) return hd()
      tm = setTimeout(async () => {
        try {
          mg("Mencari wilayah\u2026"); const r = await fetch("/area?q=" + encodeURIComponent(qv)), j = r.ok ? await r.json() : 0
          if (g !== gn) return; if (!j) throw 0
          ls.replaceChildren(); bs = []; hl = -1; if (!j.items?.length) return mg("Wilayah tidak ditemukan. Coba ketik nama kecamatan atau kode pos.")
          j.items.forEach((a) => {
            const item = c("li"), b = c("button"); b.type = "button"; b.textContent = a.label
            b.onclick = () => { id.value = a.id; lb.value = bx.value = a.label; id.dispatchEvent(new Event("change", { bubbles: true })); hd() }
            item.append(b); ls.append(item); bs.push(b)
          })
          ls.hidden = false; sa(bx, "aria-expanded", "true")
        } catch { if (g === gn) mg("Gagal memuat wilayah. Periksa koneksi lalu coba lagi.") }
      }, 250)
    })
    on(bx, "keydown", (e) => {
      if (ls.hidden || !bs.length) return e.key === "Escape" && hd()
      if (e.key === "ArrowDown") { e.preventDefault(); mk((hl + 1) % bs.length) }
      else if (e.key === "ArrowUp") { e.preventDefault(); mk(hl <= 0 ? bs.length - 1 : hl - 1) }
      else if (e.key === "Enter" && hl >= 0) { e.preventDefault(); bs[hl].click() }
      else if (e.key === "Escape") hd()
    })
    on(d, "pointerdown", (e) => { if (!ls.hidden && e.target !== bx && !ls.contains(e.target)) hd() })
  }

  qa("[data-area]").forEach(ac)
  qa("[data-copy-addr]").forEach((g) => {
    const x = g.dataset.copyAddr; if (!x) return
    const b = c("button", "btn plain btn-sm"); b.type = "button"; b.textContent = "Salin Alamat"
    let tm
    b.onclick = () => {
      navigator.clipboard?.writeText(x).catch(() => {
        const a = c("textarea"); a.value = x; d.body.append(a); a.select(); d.execCommand("copy"); a.remove()
      })
      b.textContent = "Tersalin"; clearTimeout(tm); tm = setTimeout(() => { b.textContent = "Salin Alamat" }, 2500)
    }
    const p = q(".btn.pri", g); p ? p.after(b) : g.prepend(b)
  })

  const st = q("ul.strip"), li = st ? qa("li[data-csvc]", st) : [], rt = q("[data-loket]")
  if (li.length || rt) css("data-gx-loket", '.loket-card{background:#fff;border-radius:18px;box-shadow:var(--sh);padding:14px 16px;min-width:0}.loket-card h2{font-size:17px;margin:0 0 6px}.loket-card form>label,.loket-card .pair>div>label,.loket-card fieldset>legend{margin:10px 0 4px}.loket-card .row,.stale-note{margin-top:12px}.loket-card .fold{margin-top:10px}.loket-card .fold .seg label,.w-box{background:#fff}.loket-pane.entering,.strip-info{animation:gx-pane .18s ease-out both}.strip .cbtn{display:grid;place-items:center;width:100%;height:100%;min-height:44px;padding:0 8px;border:2px solid transparent;border-radius:14px;background:0;cursor:pointer;transition:border-color .15s,background .15s}.strip .cbtn[aria-expanded=true]{border-color:var(--ac);background:var(--tint)}.strip-info{margin-top:12px;padding:14px 16px;border-radius:16px;background:var(--tile)}.strip-info b{color:var(--ink);font-size:15px}.svc-pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.svc-pills span{background:#fff;padding:4px 10px;border-radius:999px;font-size:13px;font-weight:500;color:var(--ink)}.loket-loading,.way-out{font-size:14px;margin:8px 0 0}.loket-loading{color:var(--muted)}.loket-res .out{margin-top:16px;padding-top:14px}.loket-res[data-stale="1"] .rates{opacity:.48}.loket-res[data-stale="1"] .mk{opacity:.7}.stale-note{margin-bottom:0;padding:8px 10px;border-radius:10px;background:var(--closed-bg);color:var(--closed-fg);font-size:13px;font-weight:500}.w-vis{margin:10px 0 2px;padding:10px 12px;border-radius:12px;background:var(--tile)}.w-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}.w-head label,.w-val{margin:0;font-size:14px;font-weight:600}.w-head label{color:var(--ink)}.w-val{color:var(--ac)}.w-row{display:grid;grid-template-columns:56px minmax(0,1fr);gap:10px;align-items:center}.w-box{width:56px;height:56px;display:grid;place-items:center;border-radius:10px}.w-box svg{width:50px;height:50px}.w-box g{transform-box:fill-box;transform-origin:center;transition:transform .14s ease-out}.w-range{-webkit-appearance:none;appearance:none;width:100%;height:44px;margin:0;background:transparent;cursor:pointer}.w-range::-webkit-slider-runnable-track{height:6px;border-radius:99px;background:#cbd5e1}.w-range::-moz-range-track{height:6px;border-radius:99px;background:#cbd5e1}.w-range::-webkit-slider-thumb{-webkit-appearance:none;width:22px;height:22px;margin-top:-8px;border-radius:50%;background:var(--ac);border:2px solid #fff;box-shadow:0 1px 4px #0f172a33}.w-range::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:var(--ac);border:2px solid #fff;box-shadow:0 1px 4px #0f172a33}.w-range:focus-visible{outline:3px solid var(--ac);outline-offset:2px;border-radius:8px}.w-ticks span:nth-child(2){position:absolute;left:47.4%;transform:translateX(-50%)}.w-ticks{position:relative;display:flex;justify-content:space-between;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums;margin-top:-4px}@media(min-width:720px){.loket-card{padding:20px 22px}}')
  if (li.length) {
    const io = c("div", "strip-info"); io.id = "eksp-info"; io.hidden = true; sa(io, "aria-live", "polite"); st.after(io)
    let cur
    const bs = li.map((x) => {
      const im = q("img", x), nm = x.dataset.cname || "", b = c("button", "cbtn")
      b.type = "button"; sa(b, "aria-expanded", "false"); sa(b, "aria-controls", "eksp-info"); sa(b, "aria-label", "Lihat layanan " + nm)
      b.append(im); x.append(b)
      b.onclick = () => {
        if (cur === b) { sa(b, "aria-expanded", "false"); io.hidden = true; cur = 0; return }
        bs.forEach((y) => sa(y, "aria-expanded", "false")); sa(b, "aria-expanded", "true"); cur = b
        const h = c("b"), pl = c("div", "svc-pills"); h.textContent = nm
        x.dataset.csvc.split(";").filter(Boolean).forEach((s) => {
          const [a, k, o] = s.split("|"), sp = c("span")
          sp.textContent = a + " \u00b7 " + (k === "K" ? "Kargo" : "Reguler") + (o === "1" ? " \u00b7 Bisa COD" : " \u00b7 Non-COD"); pl.append(sp)
        })
        io.replaceChildren(h, pl); io.hidden = false
      }
      return b
    })
  }

  if (!rt) return
  const ph = rt.closest(".phero"), sw = q(".loket-sw", rt), sg = q(".loket-stage", rt), dt = q("#panel-datang", sg)
  const lv = c("div", "sr-only"); sa(lv, "aria-live", "polite"); sa(lv, "aria-atomic", "true"); rt.append(lv)
  const say = (t) => { lv.textContent = ""; requestAnimationFrame(() => { lv.textContent = t }) }
  const fail = (bx, m, h, l) => { bx.replaceChildren(...mkE(m, h, l)); say(m) }
  const ts = qa(".loket-ch", sw), ids = ts.map((t) => t.dataset.ch)
  const pn = { datang: dt };
  ["ongkir", "resi"].forEach((i) => {
    const e = c("div", "loket-pane"); e.id = "panel-" + i; e.hidden = true
    sa(e, "role", "tabpanel"); sa(e, "aria-labelledby", "tab-" + i); e.append(c("div", "loket-card")); sg.append(e); pn[i] = e
  })
  sa(sw, "role", "tablist"); sa(dt, "role", "tabpanel"); sa(dt, "aria-labelledby", "tab-datang")
  ts.forEach((t, i) => { sa(t, "role", "tab"); sa(t, "aria-controls", "panel-" + ids[i]); sa(t, "aria-selected", i ? "false" : "true"); t.removeAttribute("aria-current"); t.tabIndex = i ? -1 : 0 })

  let kb = 0, vl = 0, tp = 0, cur = "datang", bh = 0
  const ld = {}, tw = new WeakMap()
  const bKb = () => {
    if (kb || !w.visualViewport) return; kb = 1
    const v = w.visualViewport, r = d.documentElement, f = () => r.toggleAttribute("data-kb", v.scale <= 1.01 && r.clientHeight - v.height > 150)
    on(v, "resize", f); on(v, "scroll", f); f()
  }
  const bVal = () => {
    if (vl) return; vl = 1
    const os = new WeakSet(), rl = (f) => os.has(f) && (os.delete(f), f.setCustomValidity(""))
    on(rt, "invalid", (ev) => {
      const f = ev.target; if (!f.setCustomValidity || f.validity.valid || (f.validity.customError && !os.has(f))) return
      const v = f.validity, m = v.valueMissing ? f.dataset.msgMissing || (f.type === "radio" ? "Pilih salah satu pilihan." : "Kolom ini wajib diisi.") : f.dataset.msgInvalid || (v.patternMismatch ? "Format belum sesuai." : v.tooShort ? "Minimal " + f.minLength + " karakter." : "Isian belum valid.")
      os.add(f); f.setCustomValidity(m)
    }, 1)
    ;["input", "change"].forEach((t) => on(rt, t, (ev) => ev.target.setCustomValidity && rl(ev.target), 1))
    on(rt, "click", (ev) => { const b = ev.target.closest("button[type=submit]"); if (b && b.form) [...b.form.elements].forEach(rl) }, 1)
  }
  const rTs = (f) => {
    const e = q(".cf-turnstile[data-sitekey]", f); if (!e) return
    const sh = () => { const a = q("[data-ts-alt]", f); if (a) a.hidden = false }
    const go = () => { if (!w.turnstile || tw.has(e)) return; try { tw.set(e, w.turnstile.render(e, { sitekey: e.dataset.sitekey, language: "id", appearance: "interaction-only", "error-callback": sh })) } catch { sh() } }
    if (w.turnstile) return go()
    if (!tp) tp = new Promise((ok, no) => d.head.append(Object.assign(c("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true, onload: ok, onerror: no })))
    tp.then(go, sh)
  }
  const xTs = (f) => { const e = q(".cf-turnstile", f); if (e && w.turnstile && tw.has(e)) try { w.turnstile.reset(tw.get(e)) } catch { e.dataset.reset = "0" } }
  const pw = (v, u) => { const n = parseFloat((u === "kg" ? v : v.replace(/\.(?=\d{3}(?:\D|$))/g, "")).replace(",", ".")); return isFinite(n) && n > 0 ? u === "kg" ? n : n / 1000 : 0 }
  const fk = (k) => k < 1 ? Math.round(k * 1000) + " g" : (Math.round(k * 10) / 10).toLocaleString("id-ID") + " kg"

  const ldO = async (cd) => {
    if (ld.o) return; ld.o = 1; cd.innerHTML = '<p class="loket-loading">Memuat kalkulator\u2026</p>'
    try {
      const r = await fetch("/ongkir"); if (!r.ok) throw 0
      const t = await r.text(); pull(t, "/*gx-form*/", "/*gx-end*/", "data-gx-form")
      const src = q('form[action="/ongkir#hasil"]', pd(t)); if (!src) throw 0
      const f = d.importNode(src, true), rb = c("div", "loket-res"); sa(rb, "aria-live", "polite"); cd.replaceChildren(f, rb)
      const wi = q("#weight", f), bt = q("button[type=submit]", f), vs = c("div", "w-vis")
      vs.innerHTML = '<div class="w-head"><label for="lw-r">Perkiraan berat</label><strong class="w-val num">1 kg</strong></div><div class="w-row"><div class="w-box"><svg viewBox="0 0 64 64" aria-hidden="true"><g id="l-pkg" stroke="#7C5229" stroke-width="2" stroke-linejoin="round"><path d="M32 8 54 19 32 30 10 19Z" fill="#D8A878"/><path d="M10 19 32 30v24L10 43Z" fill="#C48E58"/><path d="M54 19 32 30v24l22-11Z" fill="#A87340"/><path d="M28 10l8 4-16 8-6-3Z" fill="#EBD2B4" stroke="none"/></g></svg></div><div><input id="lw-r" class="w-range" type="range" min="1" max="20" value="1" aria-valuetext="1 kg"><div class="w-ticks" aria-hidden="true"><span>1 kg</span><span>10 kg</span><span>20 kg</span></div></div></div>'
      q(".grid2.pair", f)?.before(vs)
      const rg = q("#lw-r", vs), vl = q(".w-val", vs), pk = q("#l-pkg", vs)
      const uOf = () => q("input[name=unit]:checked", f)?.value === "kg" ? "kg" : "g"
      const pt = (k) => { const l = fk(k || 1), cl = Math.max(1, Math.min(20, k || 1)); pk.style.transform = "scale(" + (0.54 + (cl - 1) / 19 * 0.46).toFixed(2) + ")"; vl.textContent = l; sa(rg, "aria-valuetext", l) }
      const sy = () => { const k = pw(wi.value, uOf()); if (k) { rg.value = String(Math.max(1, Math.min(20, Math.round(k)))); pt(k) } }
      const ms = () => {
        if (!q(".rates", rb)) return
        rb.dataset.stale = "1"
        if (!q(".stale-note", rb)) {
          const p = c("p", "stale-note"); sa(p, "role", "status")
          p.textContent = "Tujuan atau berat berubah. Tekan Hitung Ulang untuk tarif terbaru."; rb.prepend(p)
        }
        bt.textContent = "Hitung Ulang"
      }
      on(rg, "input", () => { const k = +rg.value; wi.value = uOf() === "kg" ? k : k * 1000; pt(k); ms() })
      on(wi, "input", () => { sy(); ms() })
      on(f, "change", (e) => { if (e.target.name === "unit") sy(); ms() })
      on(f, "input", (e) => { if (e.target !== rg && e.target !== wi) ms() })
      sy(); ac(q("[data-area]", f)); bVal(); bKb(); rTs(f)
      let ab
      f.onsubmit = async (ev) => {
        ev.preventDefault(); if (!f.reportValidity()) return
        ab?.abort(); ab = new AbortController()
        qa("[aria-invalid]", f).forEach((x) => x.removeAttribute("aria-invalid"))
        bt.textContent = "Menghitung\u2026"
        try {
          const rs = await post("/ongkir", f, ab.signal), nd = pd(await rs.text())
          const al = q("[data-ts-alt]", f), na = q("[data-ts-alt]", nd); if (al && na && !na.hidden) al.hidden = false
          xTs(f); delete rb.dataset.stale; bt.textContent = "Hitung Ongkir"
          const out = q("#hasil.out", nd)
          if (out && rs.ok) {
            const n = d.importNode(out, true)
            qa(".rates li", n).forEach((x) => {
              if (/Termurah/.test(q(".best", x)?.textContent || "")) {
                x.dataset.cheapest = "1"; const nm = q(".num", x), m = c("mark", "mk"); m.textContent = nm.textContent; nm.replaceChildren(m)
              }
            })
            rb.replaceChildren(n); say((q("h2", n)?.textContent || "Tarif diperbarui") + ", " + qa(".rates li", n).length + " pilihan.")
          } else {
            qa('[aria-invalid="true"][name]', nd).forEach((x) => { const tg = q('[name="' + x.getAttribute("name") + '"]', f); if (tg) sa(tg, "aria-invalid", "true") })
            const em = qa(".err", nd).map((x) => x.textContent.trim()).filter(Boolean).join(" ") || "Gagal menghitung ongkir."
            fail(rb, em, "/ongkir", "Buka halaman Cek Ongkir")
          }
        } catch (er) {
          if (er?.name === "AbortError") return
          bt.textContent = "Hitung Ongkir"; fail(rb, "Koneksi bermasalah. Coba lagi.", "/ongkir", "Buka halaman Cek Ongkir")
        }
      }
    } catch { ld.o = 0; fail(cd, "Kalkulator belum bisa dimuat.", "/ongkir", "Buka halaman Cek Ongkir") }
  }

  const bUl = (bx, lk) => {
    const uf = q("#rincian", bx); if (!uf || uf.tagName !== "FORM") return
    rTs(uf); bVal()
    uf.onsubmit = async (ev) => {
      ev.preventDefault(); if (!uf.reportValidity()) return
      try {
        const rs = await post(uf.action.split("#")[0], uf), nd = pd(await rs.text())
        if (msk(rs, nd)) return location.assign(lk)
        const nx = q("#rincian", nd); if (!nx) throw 0
        const ip = d.importNode(nx, true); uf.replaceWith(ip)
        if (ip.tagName === "FORM") {
          if (!rs.ok) { ip.after(mkE("", lk, "Buka halaman Cek Resi")[1]); say(q(".err", ip)?.textContent.trim() || "Gagal membuka rincian.") }
          bUl(bx, lk)
        } else say(ip.textContent.trim())
      } catch { uf.after(...mkE("Gagal membuka rincian.", lk, "Buka halaman Cek Resi")) }
    }
  }

  const ldR = async (cd) => {
    if (ld.r) return; ld.r = 1; cd.innerHTML = '<p class="loket-loading">Memuat cek resi\u2026</p>'
    try {
      const r = await fetch("/lacak"); if (!r.ok) throw 0
      const t = await r.text(); pull(t, "/*gx-form*/", "/*gx-end*/", "data-gx-form"); pull(t, "/*gx-lacak*/", "/*gx-lacak-end*/", "data-gx-lacak")
      const src = q('form[action="/lacak"]', pd(t)); if (!src) throw 0
      const f = d.importNode(src, true), h1 = q("h1", f); if (h1) h1.replaceWith(Object.assign(c("h2", "sr-only"), { textContent: h1.textContent }))
      const rb = c("div", "loket-res"); sa(rb, "aria-live", "polite"); cd.replaceChildren(f, rb)
      const qi = q("#q", f), bt = q("button[type=submit]", f); bVal(); bKb()
      f.onsubmit = async (ev) => {
        ev.preventDefault(); if (!f.reportValidity()) return
        const lk = "/lacak?q=" + encodeURIComponent(qi.value.trim()); bt.textContent = "Mencari\u2026"
        try {
          const rs = await fetch(lk), nd = pd(await rs.text())
          if (msk(rs, nd)) return location.assign(lk)
          bt.textContent = "Cek Resi"; const out = q("#hasil.out", nd)
          if (out && rs.ok) { const ip = d.importNode(out, true); rb.replaceChildren(ip); bUl(rb, lk); say((q("h2", ip)?.textContent || "") + " " + (q(".st", ip)?.textContent || "")) }
          else fail(rb, (q(".err", nd)?.textContent || "Kiriman tidak ditemukan.").trim(), lk, "Buka halaman Cek Resi")
        } catch { bt.textContent = "Cek Resi"; fail(rb, "Koneksi bermasalah. Coba lagi.", lk, "Buka halaman Cek Resi") }
      }
    } catch { ld.r = 0; fail(cd, "Cek resi belum bisa dimuat.", "/lacak", "Buka halaman Cek Resi") }
  }

  const hId = () => /^#panel=(datang|ongkir|resi)$/.exec(location.hash)?.[1] || "datang"
  const sh = (id, pu, fc) => {
    if (!pn[id]) id = "datang"
    if (!bh) bh = Math.round(dt.getBoundingClientRect().height)
    if (bh) sg.style.minHeight = bh + "px"
    cur = id; if (ph) ph.dataset.panel = id
    ts.forEach((t) => { const k = t.dataset.ch === id; sa(t, "aria-selected", k ? "true" : "false"); t.tabIndex = k ? 0 : -1; if (k && fc) t.focus({ preventScroll: true }) })
    ids.forEach((k) => { const p = pn[k]; p.hidden = k !== id; p.classList.remove("entering"); if (k === id && !still) { void p.offsetWidth; p.classList.add("entering") } })
    if (id === "ongkir") ldO(q(".loket-card", pn.ongkir))
    else if (id === "resi") ldR(q(".loket-card", pn.resi))
    if (pu) history.pushState({ loket: id }, "", location.pathname + location.search + (id === "datang" ? "" : "#panel=" + id))
  }
  ts.forEach((t) => on(t, "click", (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return; e.preventDefault(); if (t.dataset.ch !== cur) sh(t.dataset.ch, 1, 0) }))
  on(sw, "keydown", (e) => {
    const i = ids.indexOf(cur), n = e.key === "ArrowRight" ? (i + 1) % ids.length : e.key === "ArrowLeft" ? (i + ids.length - 1) % ids.length : e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : -1
    if (n >= 0) { e.preventDefault(); sh(ids[n], 1, 1) }
  })
  on(w, "popstate", (e) => { const id = e.state?.loket || hId(); if (id !== cur) sh(id, 0, 0) })
  const i0 = hId(); history.replaceState({ loket: i0 }, "", location.href); if (i0 !== "datang") sh(i0, 0, 0)
})()
