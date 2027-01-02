// Shared by every public page: the shopkeepers and the courier (SVG, `/tokoh/<c>.svg`) change pose, and a `[data-flow]`
// block shows one step at a time. The people of the page heads (`[data-sk]`) make one short gesture when they come into
// view and again on hover or touch. Everything is readable without this file; nothing here repeats by itself.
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

  // One gesture each: [parts that move as one, pivot x, pivot y, turn in degrees, shift x, shift y, times].
  var head = ["head", 180, 186, 2.5, 0, 0, 1]
  var GESTURE = {
    mitra: [head, ["arm-r pin hand-r-grip", 122, 222, -5, 0, 0, 2]],
    bantuan: [head, ["hand-r", 118, 318, 16, 0, 0, 3]],
    tanya: [["head", 180, 186, -2, 0, 0, 1]],
    panduan: [["head", 180, 186, 0, 0, 3, 1], ["arms book hands-front", 180, 290, 0, 0, -4, 1]],
    status: [head, ["arms tablet hands-front", 180, 290, 0, 0, -5, 1]],
    "sama-sama": [["man", 104, 380, -1, 0, 0, 1], ["courier", 256, 380, 1, 0, 0, 1], ["parcel hands", 180, 300, 0, 0, -3, 1]],
    kasir: [head, ["arm-l", 240, 222, -6, 0, 0, 2]],
    hitung: [["head", 180, 188, -2, 0, 0, 1], ["arm-l", 242, 214, 2.2, 0, 0, 3]],
    kirim: [head, ["arm-r-back arm-l-back parcel hand-r hand-l", 180, 290, 0, 0, -5, 1]],
    warung: [head, ["hand-wave", 63, 196, 16, 0, 0, 3]],
    baru: [["head", 180, 186, -2, 0, 0, 1], ["arm-r-back arm-l-back carton hand-r hand-l", 180, 290, 0, 0, -5, 1]],
    jualan: [["head", 180, 188, -2, 0, 0, 1], ["arm-l", 250, 216, 3, 0, 0, 2]],
  }
  var NS = "http://www.w3.org/2000/svg", MS = 620
  // The drawn `transform` of a part stays as it is: the movement goes on a new group around it.
  function wrap(list) {
    var g = document.createElementNS(NS, "g")
    list[0].before(g)
    g.append.apply(g, list)
    return g
  }
  // A pair of eyes: one or two whites, the circles (sometimes in a group of their own), then as many lashes.
  function eyes(svg) {
    return [].filter.call(svg.querySelectorAll('circle[fill="#3B251B"]'), function (c, i) { return i % 2 === 0 }).map(function (c) {
      var own = !c.previousElementSibling, balls = [], n = own ? c.parentNode : c, whites = [], lashes = []
      for (var w = n.previousElementSibling, tint = w && w.getAttribute("fill"); w && w.getAttribute("fill") === tint; w = w.previousElementSibling) whites.unshift(w)
      if (own) { balls.push(n); n = n.nextElementSibling }
      else while (n && n.tagName === "circle") { balls.push(n); n = n.nextElementSibling }
      for (; n && lashes.length < whites.length; n = n.nextElementSibling) lashes.push(n)
      var iris = wrap(balls), lid = wrap(whites.concat(iris, lashes))
      iris.setAttribute("data-iris", ""); iris.style.transition = "transform .2s"
      lid.style.transformOrigin = c.getAttribute("cx") + "px " + c.getAttribute("cy") + "px"
      return lid
    })
  }
  function greet(el) {
    if (still || !el.gxMoves || Date.now() - el.gxLast < 1800) return
    el.gxLast = Date.now()
    el.gxMoves.forEach(function (m) {
      var q = m[1]
      m[0].animate([{ transform: "none" }, { transform: "translate(" + q[4] + "px," + q[5] + "px) rotate(" + q[3] + "deg)" }, { transform: "none" }], { duration: q[6] > 1 ? MS * .8 : MS * 1.6, iterations: q[6], easing: "ease-in-out" })
    })
    el.gxEyes.forEach(function (g) { g.animate([{ transform: "none" }, { transform: "scaleY(.08)" }, { transform: "none" }], { duration: 190, delay: 260 }) })
  }
  function people(el) {
    if (still || el.gxMoves || el.gxBusy || !el.animate) return greet(el)
    el.gxBusy = true
    var c = el.getAttribute("data-sk")
    get("/tokoh/" + c + ".svg").then(function (t) {
      var svg = document.importNode(new DOMParser().parseFromString(t, "image/svg+xml").documentElement, true)
      svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false")
      var moves = []
      ;(GESTURE[c] || []).forEach(function (q) {
        q[0].split(" ").forEach(function (k) {
          var g = svg.querySelector("#" + c + "-" + k)
          if (!g) return
          g = wrap([g]); g.style.transformOrigin = q[1] + "px " + q[2] + "px"; moves.push([g, q])
        })
      })
      el.gxEyes = eyes(svg); el.gxLast = 0; el.replaceChildren(svg); el.gxMoves = moves
      setTimeout(function () { greet(el) }, 300)
    }).catch(function () { el.gxBusy = false }) // The <img> stays.
  }
  var cast = [].slice.call(document.querySelectorAll("[data-sk]"))
  cast.forEach(function (el) {
    el.addEventListener("pointerenter", function () { greet(el) })
    el.addEventListener("pointerdown", function () { greet(el) })
  })
  if ("IntersectionObserver" in window) {
    var ig = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { ig.unobserve(x.target); people(x.target) } }) }, { threshold: .4 })
    cast.forEach(function (el) { ig.observe(el) })
  }

  var all = [].slice.call(document.querySelectorAll("[data-tk]"))
  var watch = new MutationObserver(function (l) { l.forEach(function (m) { pose(m.target) }) })
  all.forEach(function (el) { watch.observe(el, { attributes: true, attributeFilter: ["data-pose"] }) })
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { io.unobserve(x.target); load(x.target) } }) }, { rootMargin: "300px" })
    all.forEach(function (el) { io.observe(el) })
  } else all.forEach(load)

  // Eyes follow the thing that was pressed, and the mouse, for the figures in the same block.
  function look(ev) {
    var box = ev.target.closest && ev.target.closest("[data-flow],.hero,[data-look]")
    if (!box) return
    ;[].forEach.call(box.querySelectorAll("[data-tk],[data-sk]"), function (el) {
      var gs = el.querySelectorAll('g[id$="-pupils"],g[data-iris]'), r = el.getBoundingClientRect()
      if (!gs.length || !r.width) return
      var x = ev.clientX - (r.left + r.width / 2), y = ev.clientY - (r.top + r.height * .3), d = Math.hypot(x, y) || 1
      ;[].forEach.call(gs, function (g) { g.style.transform = "translate(" + (x / d * 2.2).toFixed(1) + "px," + (y / d * 1.6).toFixed(1) + "px)" })
    })
  }
  document.addEventListener("pointerdown", look)
  var waits = 0
  if (!still) document.addEventListener("pointermove", function (ev) {
    if (waits || ev.pointerType !== "mouse") return
    waits = requestAnimationFrame(function () { waits = 0; look(ev) })
  }, { passive: true })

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
