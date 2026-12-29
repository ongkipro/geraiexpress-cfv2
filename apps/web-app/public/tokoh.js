// Shared by every public page: the shopkeepers and the courier (SVG, `/tokoh/<c>.svg`) change pose, and a `[data-flow]`
// block shows one step at a time. Everything is readable without this file; nothing here plays by itself.
(function () {
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches, files = {}
  function get(u) { return files[u] || (files[u] = fetch(u).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.text() })) }
  function css(t) { return t.replace(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)/g, "translate($1px,$2px)").replace(/rotate\(([-\d.]+)\)/g, "rotate($1deg)") }

  function pose(el) {
    var c = el.getAttribute("data-tk"), svg = el.querySelector("svg")
    if (!svg || !el.gxPoses) return
    var p = el.gxPoses[c][el.getAttribute("data-pose")] || el.gxPoses[c].rest || el.gxPoses[c].arrive
    el.gxParts.forEach(function (g) {
      var k = g.id.slice(4 + c.length), v = k.match(/^(mouth|hand-r|hand-l|prop)-(\w+)$/)
      if (v) { g.removeAttribute("display"); g.style.display = p.s[v[1]] === v[2] ? "" : "none" }
      else if (g.hasAttribute("data-pivot")) g.style.transform = css(p.t[k] || "translate(0 0) rotate(0)")
    })
  }
  function load(el) {
    if (el.gxPoses || el.gxBusy) return
    el.gxBusy = true
    var c = el.getAttribute("data-tk")
    Promise.all([get("/tokoh/" + c + ".svg"), get("/tokoh/poses.json")]).then(function (r) {
      var doc = new DOMParser().parseFromString(r[0], "image/svg+xml"), svg = document.importNode(doc.documentElement, true)
      var was = el.firstElementChild
      if (was && was.tagName === "image") ["x", "y", "width", "height"].forEach(function (n) { svg.setAttribute(n, was.getAttribute(n)) })
      svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false")
      el.gxParts = [].slice.call(svg.querySelectorAll('g[id^="gx-' + c + '-"]'))
      el.gxParts.forEach(function (g) {
        var o = g.getAttribute("data-pivot")
        if (!o) return
        g.style.transformOrigin = o.split(" ").map(function (n) { return n + "px" }).join(" ")
        g.removeAttribute("transform")
      })
      el.gxPoses = JSON.parse(r[1]); el.replaceChildren(svg); pose(el)
      // The first pose is set without a movement; later ones move.
      if (!still) requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add("tk-on") }) })
    }).catch(function () { el.gxBusy = false }) // The <img> stays: the page is complete without the movement.
  }
  var all = [].slice.call(document.querySelectorAll("[data-tk]"))
  var watch = new MutationObserver(function (l) { l.forEach(function (m) { pose(m.target) }) })
  all.forEach(function (el) { watch.observe(el, { attributes: true, attributeFilter: ["data-pose"] }) })
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { io.unobserve(x.target); load(x.target) } }) }, { rootMargin: "300px" })
    all.forEach(function (el) { io.observe(el) })
  } else all.forEach(load)

  // Eyes follow the thing that was pressed, for the figures in the same block.
  document.addEventListener("pointerdown", function (ev) {
    var box = ev.target.closest && ev.target.closest("[data-flow],.hero,[data-look]")
    if (!box) return
    ;[].forEach.call(box.querySelectorAll("[data-tk]"), function (el) {
      var g = el.querySelector('g[id$="-pupils"]'), r = el.getBoundingClientRect()
      if (!g || !r.width) return
      var x = ev.clientX - (r.left + r.width / 2), y = ev.clientY - (r.top + r.height * .27), d = Math.hypot(x, y) || 1
      g.style.transform = "translate(" + (x / d * 2.2).toFixed(1) + "px," + (y / d * 1.6).toFixed(1) + "px)"
    })
  })

  // One step at a time. Step buttons `[data-step]`, panes `[data-pane]`, `data-poses="p:label k:arrive"` on the button.
  ;[].forEach.call(document.querySelectorAll("[data-flow]"), function (f) {
    var own = function (s) { return [].filter.call(f.querySelectorAll(s), function (x) { return x.closest("[data-flow]") === f }) }
    var btns = own("[data-step]"), panes = own("[data-pane]"), ol = own("ol")[0], next = own("[data-next]")[0]
    var later = 0
    function act(list) {
      var now = {}
      ;(list || "").split(" ").forEach(function (q) { var a = q.split(":"); now[a[0]] = a[1] })
      own("[data-tk]").forEach(function (el) {
        var q = now[el.getAttribute("data-tk")]
        el.classList.toggle("tk-off", !q)
        if (q) el.setAttribute("data-pose", q)
      })
    }
    function go(i, focus) {
      var b = btns[i], then = b.getAttribute("data-then")
      clearTimeout(later)
      f.setAttribute("data-at", i)
      btns.forEach(function (x, k) { x.setAttribute("aria-pressed", k === i); if (k < i) x.setAttribute("data-past", ""); else x.removeAttribute("data-past") })
      panes.forEach(function (x) { x.hidden = x.getAttribute("data-pane").split(" ").indexOf(String(i)) < 0 })
      // `data-then`: the second half of the same step (the parcel changes hands).
      act(still && then ? then : b.getAttribute("data-poses"))
      if (then && !still) later = setTimeout(function () { act(then) }, 1100)
      if (next) next.textContent = i === btns.length - 1 ? next.getAttribute("data-again") : next.getAttribute("data-next")
      if (focus) b.focus({ preventScroll: true })
      f.dispatchEvent(new CustomEvent("gx-step", { detail: i }))
    }
    btns.forEach(function (b, i) { b.addEventListener("click", function () { go(i) }) })
    if (next) next.addEventListener("click", function () { go((+f.getAttribute("data-at") + 1) % btns.length) })
    var hash = btns.map(function (b) { return b.id }).indexOf(location.hash.slice(1))
    f.classList.add("flow-on"); go(hash > 0 ? hash : 0); if (ol) ol.setAttribute("aria-live", "polite")
    addEventListener("hashchange", function () { var i = btns.map(function (b) { return b.id }).indexOf(location.hash.slice(1)); if (i >= 0) go(i, true) })
  })
})()
