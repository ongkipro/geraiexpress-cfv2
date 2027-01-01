(() => {
  const d = document, w = window
  const c = (t, k) => { const e = d.createElement(t); if (k) e.className = k; return e }
  const sa = (e, k, v) => e.setAttribute(k, v)
  const qa = (s, r = d) => [...r.querySelectorAll(s)]
  const q = (s, r = d) => r.querySelector(s)
  const on = (e, t, f, o) => e.addEventListener(t, f, o)
  const pd = (t) => new DOMParser().parseFromString(t, "text/html")
  const css = (k, s) => { if (!q("style[" + k + "]")) { const e = c("style"); sa(e, k, ""); e.textContent = s; d.head.append(e) } }
  const pull = (t, a, b, k) => { const i = t.indexOf(a), j = t.indexOf(b); if (i >= 0 && j > i) css(k, t.slice(i + a.length, j)) }
  const post = (u, f, s) => fetch(u, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(new FormData(f)), signal: s })
  const pw = (v, u) => { const n = parseFloat((u === "kg" ? v : v.replace(/\.(?=\d{3}(?:\D|$))/g, "")).replace(",", ".")); return isFinite(n) && n > 0 ? u === "kg" ? n : n / 1000 : 0 }
  const mkE = (m, h, l) => {
    const p = c("p", "err"); sa(p, "role", "alert"); p.textContent = m
    const wp = c("p", "way-out"), a = c("a"); a.href = h; a.textContent = l; wp.append(a)
    return [p, wp]
  }
  const msk = (r, nd) => r.headers.get("x-gx-masked") === "1" || nd.documentElement.hasAttribute("data-masked") || ((q(".bname", nd) || {}).textContent === "Cek Resi" && !q("#lokasi", nd))

  const ac = (bx) => {
    if (!bx || bx.dataset.ac) return; bx.dataset.ac = "1"
    const id = q("#" + bx.dataset.area + "Id"), lb = q("#" + bx.dataset.area + "Label"), ls = c("ul", "ac")
    sa(ls, "role", "listbox"); sa(bx, "role", "combobox"); sa(bx, "aria-autocomplete", "list"); ls.id = bx.dataset.area + "List"; sa(bx, "aria-controls", ls.id); bx.after(ls)
    let tm, gn = 0, hl = -1, bs = []
    const op = (v) => { ls.hidden = !v; sa(bx, "aria-expanded", v) }; op(false)
    // Drops a search under way too: its answer must not reopen the list.
    const hd = () => { clearTimeout(tm); gn++; op(false); bx.removeAttribute("aria-activedescendant"); hl = -1 }
    const mk = (n) => { hl = n; bs.forEach((b, i) => { b.classList.toggle("hl", i === hl); sa(b, "aria-selected", i === hl); if (i === hl) { sa(bx, "aria-activedescendant", b.id); b.scrollIntoView({ block: "nearest" }) } }) }
    const mg = (s) => { bx.removeAttribute("aria-activedescendant"); ls.replaceChildren(Object.assign(c("li", "ac-msg"), { textContent: s })); bs = []; op(true) }
    on(bx, "input", () => {
      id.value = lb.value = ""; clearTimeout(tm); const qv = bx.value.trim(); if (qv.length < 3) return hd(); const g = ++gn
      tm = setTimeout(async () => {
        try {
          mg("Mencari wilayah\u2026"); const r = await fetch("/area?q=" + encodeURIComponent(qv) + (bx.dataset.area === "dest" ? "&per=kecamatan" : "")), j = r.ok ? await r.json() : 0
          if (g !== gn) return; if (!j) throw 0
          ls.replaceChildren(); bs = []; hl = -1; if (!j.items?.length) return mg("Belum ketemu. Ketik nama kecamatan lebih lengkap.")
          j.items.forEach((a) => {
            const item = c("li"), b = c("button"); b.type = "button"; b.textContent = a.label
            b.id = ls.id + bs.length; b.tabIndex = -1; sa(b, "role", "option"); sa(b, "aria-selected", "false"); sa(item, "role", "presentation")
            b.onclick = () => { id.value = a.id; lb.value = bx.value = a.label; id.dispatchEvent(new Event("change", { bubbles: true })); hd() }
            item.append(b); ls.append(item); bs.push(b)
          })
          op(true)
        } catch { if (g === gn) mg("Gagal memuat wilayah. Periksa koneksi lalu coba lagi.") }
      }, 250)
    })
    on(bx, "keydown", (e) => {
      if (e.key === "Tab") return hd()
      if (ls.hidden || !bs.length) return e.key === "Escape" && hd()
      if (e.key === "ArrowDown") { e.preventDefault(); mk((hl + 1) % bs.length) }
      else if (e.key === "ArrowUp") { e.preventDefault(); mk(hl <= 0 ? bs.length - 1 : hl - 1) }
      else if (e.key === "Enter" && hl >= 0) { e.preventDefault(); bs[hl].click() }
      else if (e.key === "Escape") hd()
    })
    on(d, "pointerdown", (e) => { if (!ls.hidden && e.target !== bx && !ls.contains(e.target)) hd() })
  }

  const bindQw = (f, onCh) => {
    if (!f || f.dataset.qw) return
    const wi = q("#weight", f), pr = q(".grid2.pair", f); if (!wi || !pr) return
    f.dataset.qw = "1"
    css("data-gx-qw", ".qw{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.qw button{min-height:44px;padding:0 16px;border:0;border-radius:999px;background:var(--tile);color:var(--body);font-weight:500;font-size:14px;line-height:1;cursor:pointer;font-variant-numeric:tabular-nums;transition:background .15s,color .15s}.qw button:is(:hover,:active){background:#E8ECF3;color:var(--ink)}.qw button[aria-pressed=true]{background:var(--tint);color:var(--ac);font-weight:600}")
    const gw = c("div", "qw"); sa(gw, "role", "group"); sa(gw, "aria-label", "Pilih berat cepat")
    const qbs = [1, 2, 3, 5].map((n) => {
      const b = c("button"); b.type = "button"; b.dataset.kg = String(n); sa(b, "aria-pressed", "false"); b.textContent = n + " kg"
      gw.append(b); return b
    })
    pr.after(gw)
    const uOf = () => q("input[name=unit]:checked", f)?.value === "kg" ? "kg" : "g"
    const sy = () => { const k = pw(wi.value, uOf()); qbs.forEach((b) => sa(b, "aria-pressed", k > 0 && Math.abs(k - +b.dataset.kg) < 1e-6)) }
    qbs.forEach((b) => on(b, "click", () => {
      const n = +b.dataset.kg
      wi.value = uOf() === "kg" ? String(n) : String(n * 1000)
      sy()
      if (onCh) onCh()
    }))
    on(wi, "input", () => { sy(); if (onCh) onCh() })
    on(f, "change", (e) => { if (e.target.name === "unit") sy(); if (onCh) onCh() })
    on(f, "input", (e) => { if (e.target !== wi && onCh) onCh() })
    sy()
  }

  qa("[data-area]").forEach(ac)
  const sf = q('form[action="/ongkir#hasil"]'); if (sf) bindQw(sf)
  qa("[data-copy-addr]").forEach((g) => {
    const x = g.dataset.copyAddr; if (!x) return
    const b = c("button", "btn quiet"), sp = c("span"); b.type = "button"
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'
    sp.textContent = "Salin Alamat"; b.append(sp)
    let tm
    b.onclick = () => {
      const done = (ok) => { sp.textContent = ok ? "Tersalin" : "Belum tersalin"; clearTimeout(tm); tm = setTimeout(() => { sp.textContent = "Salin Alamat" }, 2500) }
      const old = () => { const a = c("textarea"); a.value = x; d.body.append(a); a.select(); const ok = d.execCommand("copy"); a.remove(); done(ok) }
      if (navigator.clipboard) navigator.clipboard.writeText(x).then(() => done(true), old); else old()
    }
    const p = q(".btn.pri", g); p ? p.after(b) : g.prepend(b)
  })

  const st = q("ul.strip"), li = st ? qa("li[data-csvc]", st) : [], rt = q("[data-loket]")
  if (li.length || rt) css("data-gx-loket", '.loket-card{background:#fff;border-radius:16px;box-shadow:var(--sh);padding:16px;min-width:0}.loket-card h2{font-size:20px;font-weight:600;margin:0 0 8px}.loket-card form>label,.loket-card .pair>div>label,.loket-card fieldset>legend{margin:12px 0 4px}.loket-card :is(.row,.fold),.stale-note{margin-top:12px}.loket-card .fold .seg label{background:#fff}.strip .cbtn{display:flex;align-items:center;justify-content:center;width:100%;min-width:48px;min-height:48px;padding:8px 4px;border:0;border-radius:12px;background:transparent;cursor:pointer;transition:background .15s}.strip .cbtn:hover{background:var(--tile)}.strip .cbtn[aria-expanded=true]{background:var(--tint)}.strip-info{margin-top:12px;padding:16px;border-radius:16px;background:var(--tile)}.strip-info b{color:var(--ink);font-size:16px;font-weight:500}.svc-pills{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.svc-pills span{background:#fff;padding:4px 12px;border-radius:999px;font-size:14px;font-weight:400;color:var(--ink)}.loket-loading,.way-out{font-size:14px;margin:8px 0 0}.loket-loading{color:var(--muted)}.loket-res .out{margin-top:16px;padding-top:16px}.loket-res[data-stale="1"] .rates{opacity:.48}.loket-res[data-stale="1"] .mk{opacity:.7}.stale-note{margin-bottom:0;padding:8px 12px;border-radius:12px;background:var(--closed-bg);color:var(--closed-fg);font-size:14px;font-weight:500}@media(min-width:720px){.loket-card{padding:24px}}@media(min-width:960px){.strip .cbtn{width:auto;padding:8px}.strip:is([data-n="6"],[data-n="7"],[data-n="8"],[data-n="9"]) li:first-child .cbtn{padding-left:0;justify-content:flex-start}.strip:is([data-n="6"],[data-n="7"],[data-n="8"],[data-n="9"]) li:last-child .cbtn{padding-right:0;justify-content:flex-end}}')
  if (li.length) {
    st.classList.add("has-cbtn")
    const ht = c("p", "strip-hint"); ht.textContent = "Ketuk logo untuk lihat layanan"
    const io = c("div", "strip-info"); io.id = "eksp-info"; io.hidden = true; sa(io, "aria-live", "polite"); st.after(ht, io)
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

  // `/lacak` has the form in the page itself: the same search, without loading the page again.
  const lf = rt ? 0 : q('form[action="/lacak"]'), rw = rt || lf?.parentElement
  if (!rw) return
  const lv = c("div", "sr-only"); sa(lv, "aria-live", "polite"); sa(lv, "aria-atomic", "true"); rw.append(lv)
  const say = (t) => { lv.textContent = ""; requestAnimationFrame(() => { lv.textContent = t }) }
  const pR = "Buka halaman Cek Resi", pO = "Buka halaman Cek Ongkir"
  const fail = (bx, m, h, l) => { bx.replaceChildren(...mkE(m, h, l)); say(m) }
  let vl = 0, tp = 0
  const tw = new WeakMap()
  const bVal = () => {
    if (vl || lf) return; vl = 1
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
  const bUl = (bx, lk, bad) => {
    const uf = q("#rincian", bx); if (!uf || uf.tagName !== "FORM") return
    const eb = c("div"); uf.after(eb); if (bad) eb.append(mkE("", lk, pR)[1])
    rTs(uf); bVal()
    uf.onsubmit = async (ev) => {
      ev.preventDefault(); if (!uf.reportValidity()) return
      eb.replaceChildren()
      try {
        const rs = await post(uf.action.split("#")[0], uf), nd = pd(await rs.text())
        if (!uf.isConnected) return
        if (msk(rs, nd)) return location.assign(lk)
        const nx = q("#rincian", nd); if (!nx) throw 0
        const ip = d.importNode(nx, true); uf.replaceWith(ip); eb.remove()
        if (ip.tagName === "FORM") {
          if (!rs.ok) say(q(".err", ip)?.textContent.trim() || "Gagal membuka rincian.")
          bUl(bx, lk, !rs.ok)
        } else say(ip.textContent.trim())
      } catch { xTs(uf); eb.replaceChildren(...mkE("Gagal membuka rincian.", lk, pR)) }
    }
  }
  const bR = (f, rb, pg) => {
    const qi = q("#q", f), bt = q("button[type=submit]", f); let ab
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (!f.reportValidity()) return
      const lk = "/lacak?q=" + encodeURIComponent(qi.value.trim()); bt.textContent = "Mencari\u2026"; sa(rb, "aria-busy", "true")
      const end = () => { bt.textContent = "Cek Resi"; rb.removeAttribute("aria-busy") }
      const no = (m, l) => { fail(rb, m, lk, l); if (pg && l === pR) q(".way-out", rb)?.remove() }
      ab?.abort(); ab = new AbortController()
      try {
        const rs = await fetch(lk, { signal: ab.signal }), nd = pd(await rs.text())
        if (msk(rs, nd) || (pg && msk(rs, d))) return location.assign(lk)
        end(); const out = q("#hasil.out", nd)
        if (pg) {
          history.replaceState(null, "", lk)
          const wl = (r) => qa('a[href^="https://wa.me/"]', r).filter((a) => !a.closest("#hasil")), nw = wl(nd); wl(d).forEach((a, i) => { if (nw[i]) a.href = nw[i].href })
        }
        if (out && rs.ok) { const ip = d.importNode(out, true); rb.replaceChildren(ip); bUl(rb, lk); say((q("h2", ip)?.textContent || "") + " " + (q(".st", ip)?.textContent || "")) }
        else no((q(".err", nd)?.textContent || "Kiriman tidak ditemukan.").trim(), pR)
      } catch (er) { if (er?.name === "AbortError") return; end(); no("Koneksi bermasalah. Coba lagi.", pg ? "Coba Lagi" : pR) }
    }
  }
  if (lf) {
    const rb = c("div", "loket-res"); while (lf.nextSibling) rb.append(lf.nextSibling); lf.after(rb, lv)
    return bR(lf, rb, 1)
  }
  const ph = rt.closest(".phero"), sw = q(".loket-sw", rt), sg = q(".loket-stage", rt), dt = q("#panel-datang", sg), hd = q(".hdr-dir")
  const ts = qa(".loket-ch", sw), ids = ts.map((t) => t.dataset.ch)
  const pn = { datang: dt };
  ["ongkir", "resi"].forEach((i) => {
    const e = c("div", "loket-pane"); e.id = "panel-" + i; e.hidden = true
    sa(e, "role", "tabpanel"); sa(e, "aria-labelledby", "tab-" + i); e.append(c("div", "loket-card")); sg.append(e); pn[i] = e
  })
  sa(sw, "role", "tablist"); sa(dt, "role", "tabpanel"); sa(dt, "aria-labelledby", "tab-datang")
  ts.forEach((t, i) => { sa(t, "role", "tab"); sa(t, "aria-controls", "panel-" + ids[i]); sa(t, "aria-selected", !i); t.removeAttribute("aria-current"); t.tabIndex = i ? -1 : 0 })

  let kb = 0, cur = "datang", bh = 0
  const ld = {}
  const bKb = () => {
    if (kb || !w.visualViewport) return; kb = 1
    const v = w.visualViewport, r = d.documentElement, f = () => r.toggleAttribute("data-kb", v.scale <= 1.01 && r.clientHeight - v.height > 150)
    on(v, "resize", f); on(v, "scroll", f); f()
  }
  const ldO = async (cd) => {
    if (ld.o) return; ld.o = 1; cd.innerHTML = '<p class="loket-loading">Memuat kalkulator\u2026</p>'
    try {
      const r = await fetch("/ongkir"); if (!r.ok) throw 0
      const t = await r.text(); pull(t, "/*gx-form*/", "/*gx-end*/", "data-gx-form")
      const src = q('form[action="/ongkir#hasil"]', pd(t)); if (!src) throw 0
      const f = d.importNode(src, true), rb = c("div", "loket-res"); sa(rb, "aria-live", "polite"); cd.replaceChildren(f, rb)
      const bt = q("button[type=submit]", f)
      let rv = 0
      const ms = () => {
        rv++; if (!q(".rates", rb)) return
        rb.dataset.stale = "1"
        if (!q(".stale-note", rb)) {
          const p = c("p", "stale-note"); sa(p, "role", "status")
          p.textContent = "Tujuan atau berat berubah. Tekan Hitung Ulang untuk tarif terbaru."; rb.prepend(p)
        }
        bt.textContent = "Hitung Ulang"
      }
      bindQw(f, ms); ac(q("[data-area]", f)); bVal(); bKb(); rTs(f)
      let ab
      f.onsubmit = async (ev) => {
        ev.preventDefault(); if (!f.reportValidity()) return
        ab?.abort(); ab = new AbortController()
        qa("[aria-invalid]", f).forEach((x) => x.removeAttribute("aria-invalid"))
        bt.textContent = "Menghitung\u2026"; const at = rv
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
            if (at !== rv) ms()
          } else {
            qa('[aria-invalid="true"][name]', nd).forEach((x) => { const tg = q('[name="' + x.getAttribute("name") + '"]', f); if (tg) sa(tg, "aria-invalid", "true") })
            const em = qa(".err", nd).map((x) => x.textContent.trim()).filter(Boolean).join(" ") || "Gagal menghitung ongkir."
            fail(rb, em, "/ongkir", pO)
          }
        } catch (er) {
          if (er?.name === "AbortError") return
          bt.textContent = "Hitung Ongkir"; fail(rb, "Koneksi bermasalah. Coba lagi.", "/ongkir", pO)
        }
      }
    } catch { ld.o = 0; fail(cd, "Kalkulator belum bisa dimuat.", "/ongkir", pO) }
  }

  const ldR = async (cd) => {
    if (ld.r) return; ld.r = 1; cd.innerHTML = '<p class="loket-loading">Memuat cek resi\u2026</p>'
    try {
      const r = await fetch("/lacak"); if (!r.ok) throw 0
      const t = await r.text(); pull(t, "/*gx-form*/", "/*gx-end*/", "data-gx-form"); pull(t, "/*gx-lacak*/", "/*gx-lacak-end*/", "data-gx-lacak")
      const src = q('form[action="/lacak"]', pd(t)); if (!src) throw 0
      const f = d.importNode(src, true), h1 = q("h1", f); if (h1) h1.replaceWith(Object.assign(c("h2", "sr-only"), { textContent: h1.textContent }))
      const rb = c("div", "loket-res"); sa(rb, "aria-live", "polite"); cd.replaceChildren(f, rb)
      bVal(); bKb(); bR(f, rb)
    } catch { ld.r = 0; fail(cd, "Cek resi belum bisa dimuat.", "/lacak", pR) }
  }

  const hId = () => /^#panel=(datang|ongkir|resi)$/.exec(location.hash)?.[1] || "datang"
  const sh = (id, pu, fc) => {
    if (!pn[id]) id = "datang"
    if (!bh) {
      bh = Math.round(dt.getBoundingClientRect().height)
      const hm = ph && q(".hero-media", ph)
      if (hm && w.innerWidth >= 860) hm.style.maxHeight = Math.round(hm.getBoundingClientRect().height) + "px"
    }
    if (bh) sg.style.minHeight = bh + "px"
    cur = id; if (ph) ph.dataset.panel = id
    if (hd) hd.hidden = id === "datang"
    ts.forEach((t) => { const k = t.dataset.ch === id; sa(t, "aria-selected", k); t.tabIndex = k ? 0 : -1; if (k && fc) t.focus({ preventScroll: true }) })
    ids.forEach((k) => { pn[k].hidden = k !== id })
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
  const i0 = hId(); history.replaceState({ loket: i0 }, "", location.href); if (hd) hd.hidden = i0 === "datang"; if (i0 !== "datang") sh(i0, 0, 0)
})()
