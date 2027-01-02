// `/cek-ongkir` (TASK-904, DEC-409, visual 09 §9.9): publish prices between two kecamatan, for anyone, without an account.
// A plain GET form: a result can be reloaded, shared and opened without JavaScript. The kecamatan in the address is only
// text; name and area id both come from our own search, so a made-up link cannot put its words on this page.
import { isWeightInBounds, parseWeight } from "@gx/domain/weight"
import { hit } from "../auth/throttle"
import { searchDistricts } from "../couriers/areas"
import { AppError } from "../http/envelope"
import { escapeHtml as e } from "../http/pages"
import { ipHash } from "../http/request"
import { goodsValueNote, RATES_INCOMPLETE_NOTE } from "../pricing/quote/messages"
import { publicRates, type PublicRates } from "../pricing/public-rates"
import { icon } from "./icons"
import { courierImg as logoOf } from "../minisite/html"
import { closing, COURIERS, courierImg, faqList, pageHead } from "./pages"

export const ONGKIR_PATH = "/cek-ongkir"
const KG = [1, 2, 3, 5, 10]
const PER_MINUTE = 20

type Place = { id: string; label: string }
type Side = "dari" | "ke"
const SIDES: Array<[Side, string]> = [["dari", "Kecamatan pengirim"], ["ke", "Kecamatan penerima"]]

const FAQ: Array<[string, string]> = [
  ["Kenapa harga di gerai bisa berbeda?", "Halaman ini menampilkan tarif normal ekspedisi. Gerai menimbang ulang paket Anda, lalu bisa menambah biaya packing atau memberi potongan."],
  ["Kapan pakai Kargo?", "Untuk paket mulai 5 kg. Di sebagian rute, ekspedisi baru menerima Kargo mulai 10 kg."],
  ["Bagaimana berat paket dihitung?", "Ekspedisi membulatkan berat ke kilogram. Paket besar tapi ringan dihitung dari ukurannya: panjang × lebar × tinggi (cm) dibagi 6.000, atau 4.000 di beberapa layanan."],
  ["Di mana saya bisa mengirim paketnya?", "Bawa paket ke gerai GeraiExpress di kota Anda. Petugas menimbang paket, mencetak resi, lalu kurir mengambilnya dari gerai."],
]

const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`
const kg = (gram: number) => `${(gram / 1000).toLocaleString("id-ID")} kg`

/** The kecamatan a typed or picked text stands for, or the ones it could be. */
async function findPlace(env: Env, text: string): Promise<{ place: Place } | { choices: Place[] }> {
  const same = (x: Place) => x.label.toLowerCase() === text.toLowerCase()
  const byName = (await searchDistricts(env, text.split(",")[0]!.trim())).items
  const items = byName.some(same) || !text.includes(",") ? byName : (await searchDistricts(env, text)).items
  const place = items.find(same) ?? (items.length === 1 ? items[0] : undefined)
  return place ? { place } : { choices: items.slice(0, 8) }
}

const address = (v: Record<string, string>) => `${ONGKIR_PATH}?${new URLSearchParams(v)}#hasil`

function resultHtml(r: PublicRates, v: { from: Place; to: Place; gram: number; cargo: boolean }, gerai: boolean, directoryOrigin: string): string {
  const short = (p: Place) => e(p.label.split(",")[0]!)
  const head = `<h2>${short(v.from)} ke ${short(v.to)}</h2><p class="ck-sub">${kg(v.gram)}, ${v.cargo ? "Kargo" : "Reguler"}</p>`
  if (!r.rates.length)
    return `${head}<p class="ck-msg" role="status">${r.incomplete ? "Tarif belum bisa diambil. Coba lagi sebentar lagi." : r.belowMinimum ? "Berat paket masih di bawah batas Kargo untuk rute ini. Pilih Reguler." : "Belum ada ekspedisi untuk rute ini."}</p>`
  const ask = goodsValueNote(r.rates.map((x) => x.courierCode))
  return `${head}<ul class="rates">${r.rates.map((x) => `<li><span class="clogo">${logoOf(x.courierCode, true)}</span><span class="rate-main"><span class="rate-name">${e(x.label)}</span><span class="rate-meta">${[x.eta ? `Estimasi ${e(x.eta)}` : "", x.billedGram > v.gram ? `Dihitung ${kg(x.billedGram)}` : ""].filter(Boolean).map((t) => `<span>${t}</span>`).join("")}${x === r.termurah ? '<span class="chip on">Termurah</span>' : ""}${x === r.tercepat ? '<span class="chip">Tercepat</span>' : ""}</span></span><span class="num">${x === r.termurah ? `<span class="mk">${rp(x.priceIdr)}</span>` : rp(x.priceIdr)}</span></li>`).join("")}</ul>
<p class="ck-note">Harga akhir mengikuti gerai.${ask ? ` ${ask}` : ""}${r.incomplete ? ` ${RATES_INCOMPLETE_NOTE}` : ""}</p>
${gerai ? `<a class="cta" href="${e(directoryOrigin)}/">${icon("pin", 20)}Cari Gerai Terdekat</a>` : ""}`
}

export async function renderOngkir(env: Env, request: Request, app: string, gerai: boolean, directoryOrigin: string): Promise<{ body: string; status: number; asked: boolean }> {
  const q = new URL(request.url).searchParams
  const text = (k: string) => (q.get(k) ?? "").trim().replace(/\s+/g, " ").slice(0, 120)
  const v: Record<"dari" | "ke" | "berat" | "layanan", string> = { dari: text("dari"), ke: text("ke"), berat: text("berat").slice(0, 8) || "1", layanan: q.get("layanan") === "kargo" ? "kargo" : "reguler" }
  const cargo = v.layanan === "kargo"
  const asked = q.has("dari") || q.has("ke")
  const errors: Partial<Record<Side | "berat", string>> = {}
  const choices: Partial<Record<Side, Place[]>> = {}
  let status = 200
  let result = ""
  if (asked && request.method === "GET") {
    const gram = /^\d+([.,]\d+)?$/.test(v.berat) ? parseWeight(v.berat, "kg") : 0
    if (!isWeightInBounds(gram)) errors.berat = "Isi 0,01 sampai 100 kg. Contoh: 500 gram ditulis 0,5."
    else if (cargo && gram < 5000) errors.berat = "Kargo untuk paket mulai 5 kg."
    for (const [k] of SIDES) if (v[k].length < 3) errors[k] = "Isi nama kecamatan, minimal 3 huruf."
    try {
      if (!Object.keys(errors).length) {
        const now = Date.now()
        if (!(await hit(env.DB, `brand-ongkir:${await ipHash(env.AUTH_SESSION_PEPPER, request)}`, PER_MINUTE, 60_000, now)).allowed) throw new AppError(429, "QUOTE_RATE_LIMITED", "Terlalu banyak cek ongkir. Coba lagi sebentar lagi.")
        const found = await Promise.all(SIDES.map(([k]) => findPlace(env, v[k])))
        const places = found.map((f, i) => {
          const k = SIDES[i]![0]
          if ("place" in f) { v[k] = f.place.label; return f.place }
          choices[k] = f.choices
          errors[k] = f.choices.length ? "Pilih salah satu kecamatan:" : "Kecamatan tidak ditemukan. Periksa ejaannya."
          return null
        })
        const [from, to] = places
        if (from && to) result = resultHtml(await publicRates(env, { origin: from.id, destination: to.id, weightGram: gram, serviceClass: cargo ? "cargo" : "regular" }, now), { from, to, gram, cargo }, gerai, directoryOrigin)
      }
      if (Object.keys(errors).length) status = 422
    } catch (err) {
      status = err instanceof AppError ? err.status : 502
      result = `<p class="ck-msg" role="alert">${e(err instanceof AppError ? err.userMessage : "Cek ongkir gagal. Coba lagi.")}</p>`
    }
  }
  const error = (k: Side | "berat") => (errors[k] ? `<p class="ck-err" id="${k}-err" role="alert">${errors[k]}</p>` : "")
  const invalid = (k: Side | "berat") => (errors[k] ? ` aria-invalid="true" aria-describedby="${k}-err"` : "")
  const area = ([k, label]: [Side, string]) => `<div class="fld"><label for="${k}">${label}</label><div class="sel"><input id="${k}" name="${k}" value="${e(v[k])}" data-area required minlength="3" maxlength="120" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Masukkan kecamatan" data-msg-missing="Isi ${label.toLowerCase()}."${invalid(k)}></div>${error(k)}${choices[k]?.length ? `<ul class="ck-pick">${choices[k]!.map((c) => `<li><a rel="nofollow" href="${e(address({ ...v, [k]: c.label }))}">${e(c.label)}</a></li>`).join("")}</ul>` : ""}</div>`
  const radio = (value: string, label: string) => `<label><input type="radio" name="layanan" value="${value}"${v.layanan === value ? " checked" : ""}><span>${label}</span></label>`
  const empty = `<h2>${Object.keys(COURIERS).length} Ekspedisi Dicek Sekaligus</h2><ul class="ck-logos">${Object.keys(COURIERS).map((k) => `<li>${courierImg(k, 26)}</li>`).join("")}</ul>`
  return {
    status,
    asked,
    body: `${pageHead("Cek Ongkir dan Tarif Pengiriman", "Isi kecamatan asal, tujuan, dan berat. Yang termurah tampil paling atas.", "kirim")}
<section class="sec tight" aria-label="Cek ongkir"><div class="wrap ck">
<form class="sim-stage" action="${ONGKIR_PATH}#hasil" method="get" id="ck">
${SIDES.map(area).join("\n")}
<div class="fld"><label for="berat">Berat paket (kg)</label><input id="berat" name="berat" value="${e(v.berat)}" required inputmode="decimal" maxlength="8" pattern="[0-9]+([.,][0-9]+)?" placeholder="Masukkan berat" data-msg-missing="Isi berat paket." data-msg-invalid="Isi berat dengan angka, contoh 1 atau 0,5."${invalid("berat")}>${error("berat")}
<div class="qw" id="ck-kg" role="group" aria-label="Pilih berat cepat" hidden>${KG.map((n) => `<button type="button" data-kg="${n}">${n} kg</button>`).join("")}</div></div>
<fieldset class="ck-seg"><legend>Layanan</legend><div>${radio("reguler", "Reguler")}${radio("kargo", "Kargo, mulai 5 kg")}</div></fieldset>
<button class="cta" type="submit">Cek Ongkir</button>
</form>
<div class="ck-out" id="hasil">${result || empty}</div>
</div></section>
<section class="sec" aria-labelledby="ck-faq"><div class="wrap"><h2 id="ck-faq">Yang Sering Ditanyakan</h2>
${faqList(FAQ)}</div></section>
${closing(app, "/cara-kerja", "Lihat Cara Kerja", ["mitra", "kasir"])}`,
  }
}

export const ONGKIR_SCRIPT = `<script>
(function(){
  var d=document,f=d.getElementById("ck");if(!f)return;
  var w=d.getElementById("berat"),box=d.getElementById("ck-kg"),kgs=[].slice.call(box.children),go=f.querySelector("[type=submit]");
  box.hidden=false;
  function sync(){var n=parseFloat(w.value.replace(",","."));kgs.forEach(function(b){b.setAttribute("aria-pressed",String(+b.dataset.kg===n))})}
  kgs.forEach(function(b){b.addEventListener("click",function(){w.value=b.dataset.kg;w.dispatchEvent(new Event("input",{bubbles:true}))})});
  w.addEventListener("input",sync);sync();
  var out=d.getElementById("hasil"),ask=0,rv=0,busy=false,all=function(s,r){return [].slice.call((r||d).querySelectorAll(s))};
  function idle(){busy=false;go.disabled=false;go.textContent="Cek Ongkir";out.style.minHeight="";out.removeAttribute("aria-busy");var ld=out.querySelector(".ck-load");if(ld)ld.remove()}
  function stale(){if(!out.querySelector(".rates")||busy)return;out.dataset.stale="1";if(!out.querySelector(".ck-stale")){var p=d.createElement("p");p.className="ck-stale";p.setAttribute("role","status");p.textContent="Isian berubah. Tekan Cek Ongkir untuk tarif terbaru.";out.prepend(p)}}
  function touched(){rv++;if(!busy)stale()}
  f.addEventListener("input",touched);f.addEventListener("change",touched);
  out.setAttribute("aria-live","polite");
  function load(url){
    var me=++ask,at=rv;busy=true;go.disabled=true;go.textContent="Mengecek\u2026";
    out.style.minHeight=Math.round(out.getBoundingClientRect().height)+"px";
    var old=out.querySelector(".ck-stale");if(old)old.remove();delete out.dataset.stale;
    out.setAttribute("aria-busy","true");
    if(!out.querySelector(".ck-load")){var ld=d.createElement("p");ld.className="ck-load";ld.setAttribute("role","status");var sp=d.createElement("span");sp.className="ck-spin";sp.setAttribute("aria-hidden","true");ld.append(sp,"Memeriksa tarif ekspedisi\u2026");out.prepend(ld)}
    fetch(url.split("#")[0]).then(function(r){return r.text()}).then(function(t){
      if(me!==ask)return;
      var n=new DOMParser().parseFromString(t,"text/html"),no=n.getElementById("hasil"),nf=n.getElementById("ck");if(!no||!nf)throw 0;
      all(".ck-err,.ck-pick",f).forEach(function(x){x.remove()});
      var was=all(".fld",f);all(".fld",nf).forEach(function(x,i){
        all(".ck-err,.ck-pick",x).forEach(function(y){was[i].append(d.importNode(y,true))});
        var a=was[i].querySelector("input"),b=x.querySelector("input");a.value=b.value;
        ["aria-invalid","aria-describedby"].forEach(function(k){if(b.hasAttribute(k))a.setAttribute(k,b.getAttribute(k));else a.removeAttribute(k)})});
      sync();out.style.minHeight="";out.replaceChildren.apply(out,all("*",no).filter(function(x){return x.parentNode===no}).map(function(x){return d.importNode(x,true)}));
      history.replaceState(null,"",url);idle();if(at!==rv)stale();
      var bad=f.querySelector("[aria-invalid]");if(bad)bad.focus();else{var top=out.getBoundingClientRect().top;if(top<80||top>innerHeight/2)out.scrollIntoView()}
    }).catch(function(){if(me===ask){out.style.minHeight="";location.assign(url)}});
  }
  f.addEventListener("submit",function(ev){ev.preventDefault();load(f.getAttribute("action").split("#")[0]+"?"+new URLSearchParams(new FormData(f))+"#hasil")});
  f.addEventListener("click",function(ev){var a=ev.target.closest(".ck-pick a");if(a&&!ev.ctrlKey&&!ev.metaKey&&!ev.shiftKey){ev.preventDefault();load(a.getAttribute("href"))}});
  addEventListener("pageshow",idle);
  [].forEach.call(f.querySelectorAll("[data-area]"),function(x){
    var ul=d.createElement("ul"),opts=[],at=-1,run=0,tm;
    ul.className="sel-list";ul.id=x.id+"-list";ul.hidden=true;ul.setAttribute("role","listbox");ul.setAttribute("aria-label","Pilihan kecamatan");x.after(ul);
    x.setAttribute("role","combobox");x.setAttribute("aria-autocomplete","list");x.setAttribute("aria-controls",ul.id);x.setAttribute("aria-expanded","false");
    function open(y){ul.hidden=!y;x.setAttribute("aria-expanded",String(y))}
    function close(){clearTimeout(tm);run++;open(false);at=-1;x.removeAttribute("aria-activedescendant")}
    function say(t){var li=d.createElement("li");li.className="ck-say";li.textContent=t;li.setAttribute("role","status");ul.replaceChildren(li);opts=[];at=-1;x.removeAttribute("aria-activedescendant");open(true)}
    function mark(n){at=n;opts.forEach(function(o,i){o.classList.toggle("hl",i===n);o.setAttribute("aria-selected",String(i===n))});x.setAttribute("aria-activedescendant",opts[n].id);opts[n].scrollIntoView({block:"nearest"})}
    function pick(t){x.value=t;x.dispatchEvent(new Event("change",{bubbles:true}));close()}
    x.addEventListener("input",function(){
      clearTimeout(tm);var t=x.value.trim();if(t.length<3)return close();var me=++run;
      tm=setTimeout(function(){
        say("Mencari kecamatan…");
        fetch("/area?q="+encodeURIComponent(t)).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(j){
          if(me!==run)return;
          if(!j.items.length)return say("Belum ketemu. Ketik nama kecamatan lebih lengkap.");
          at=-1;opts=j.items.map(function(a,i){
            var li=d.createElement("li"),b=d.createElement("span"),s=d.createElement("span"),m=d.createElement("span"),p=a.label.split(", ");
            li.className="sel-opt";li.id=ul.id+i;li.setAttribute("role","option");li.setAttribute("aria-selected","false");
            b.className="opt-text";m.className="opt-main";s.className="opt-sub";m.textContent=p[0];s.textContent=p.slice(1).join(", ");b.append(m," ",s);li.append(b);
            li.addEventListener("click",function(){pick(a.label)});return li});
          ul.replaceChildren.apply(ul,opts);open(true);
        }).catch(function(){if(me===run)say("Kecamatan belum bisa dimuat. Coba lagi.")});
      },250);
    });
    x.addEventListener("keydown",function(ev){
      if(ev.key==="Tab"||ev.key==="Escape")return close();
      if(ul.hidden||!opts.length)return;
      if(ev.key==="ArrowDown"){ev.preventDefault();mark((at+1)%opts.length)}
      else if(ev.key==="ArrowUp"){ev.preventDefault();mark(at<1?opts.length-1:at-1)}
      else if(ev.key==="Enter"&&at>-1){ev.preventDefault();opts[at].click()}
    });
    d.addEventListener("pointerdown",function(ev){if(!ul.hidden&&ev.target!==x&&!ul.contains(ev.target))close()});
  });
})()
</script>`
