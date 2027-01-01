// `/gerai-terdekat` (TASK-896, DEC-404, visual 09 §9.8): the gerai that asked to be listed, one flat grid ordered by kota.
// Everything is in the HTML for search engines; the script only filters and sorts. The visitor's position never leaves
// the browser.
import type { ListedGerai } from "../directory"
import { escapeHtml as e } from "../http/pages"
import { initials } from "../minisite/html"
import { icon } from "./icons"

/** More kota than this are found by typing. */
const CHIPS = 10
/** About 100 m: enough to sort by. */
const near = (n: number) => n.toFixed(3)

/** Found with and without the spaces: people type `gunungkidul`. */
const words = (s: string) => `${s} ${s.replace(/\s+/g, "")}`.toLowerCase()

const card = (g: ListedGerai) => `<li data-kota="${e(g.city)}" data-cari="${e(words(`${g.name} ${g.district} ${g.city}`))}"${g.latitude !== null && g.longitude !== null ? ` data-pos="${near(g.latitude)},${near(g.longitude)}"` : ""}><a class="gloc" href="${e(g.url)}">
<span class="gloc-i" aria-hidden="true">${e(initials(g.name))}</span>
<span class="gloc-b"><span class="gloc-k">${e(g.city)}</span><strong>${e(g.name)}</strong><span class="gloc-a">${icon("pin", 18)}<span>${e(g.street)}, ${e(g.district)}</span></span></span>
<span class="gloc-f"><span class="gloc-d" hidden></span><span class="gloc-go">Lihat Gerai${icon("right", 18)}</span></span></a></li>`

// lazy: every gerai in one page (about 50 KB gzip at 300); pages per kota when a kota has enough of them.
export function geraiBody(list: ListedGerai[], app: string): string {
  const open = `<a class="cta" href="${e(app)}/daftar">Buka Gerai di Sini</a>`
  if (!list.length)
    return `<section class="sec tight"><div class="wrap"><div class="gempty"><p>Belum ada gerai yang tampil di halaman ini.</p>${open}</div></div></section>`
  const perKota = new Map<string, number>()
  for (const g of list) perKota.set(g.city, (perKota.get(g.city) ?? 0) + 1)
  const kota = [...perKota].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "id")).slice(0, CHIPS)
  return `<section class="sec tight" aria-labelledby="gerai-title"><div class="wrap gidx-shell gloc-w">
<div class="gtools" role="search" aria-label="Cari gerai">
<div class="gloc-cari"><div class="gsearch">${icon("search", 22)}<label class="sr" for="gerai-cari">Cari kota, kecamatan, atau nama gerai</label><input id="gerai-cari" type="search" placeholder="Masukkan kota atau kecamatan" autocomplete="off"></div>
<button type="button" class="cta soft" id="gerai-lokasi" hidden>${icon("pin", 20)}Pakai Lokasi Saya</button></div>
<p class="gcount" id="gerai-info" aria-live="polite"></p>
${kota.length > 1 ? `<div class="groles" role="group" aria-label="Saring menurut kota"><button type="button" data-kota="" aria-pressed="true">Semua</button>${kota.map(([k, n]) => `<button type="button" data-kota="${e(k)}" aria-pressed="false">${e(k)}${n > 1 ? ` (${n})` : ""}</button>`).join("")}</div>` : ""}
</div>
<div><h2 id="gerai-title" class="sr">Daftar Gerai</h2>
<ul class="glocs" id="gerai-list">${list.map(card).join("\n")}</ul>
<div class="gempty hidden" id="gerai-kosong"><p>Punya toko di sana? Jadilah yang pertama.</p>${open}</div></div>
</div></section>`
}

export const GERAI_SCRIPT = `<script>
(function(){
  var d=document,inp=d.getElementById("gerai-cari");if(!inp)return;
  var ul=d.getElementById("gerai-list"),rows=[].slice.call(ul.children),info=d.getElementById("gerai-info"),none=d.getElementById("gerai-kosong"),btn=d.getElementById("gerai-lokasi"),chips=[].slice.call(d.querySelectorAll(".groles button")),kota="",sorted=false;
  function show(){
    var words=inp.value.toLowerCase().replace(/\\b(kabupaten|kab|kecamatan|kec)\\b\\.?/g," ").split(/[\\s,]+/).filter(Boolean),n=0;
    rows.forEach(function(r){var ok=(!kota||r.dataset.kota===kota)&&words.every(function(w){return r.dataset.cari.indexOf(w)>-1});r.hidden=!ok;if(ok)n++});
    none.classList.toggle("hidden",n>0);ul.hidden=!n;
    info.textContent=n?(words.length||kota?n+" gerai ditemukan. ":"")+(sorted?"Urut dari yang terdekat. Lokasi Anda tidak disimpan.":""):"Belum ada gerai di daerah itu.";
  }
  function pick(k){kota=k;chips.forEach(function(c){c.setAttribute("aria-pressed",String(c.dataset.kota===k))})}
  inp.addEventListener("input",function(){if(inp.value)pick("");show()});
  chips.forEach(function(c){c.addEventListener("click",function(){pick(c.dataset.kota);inp.value="";show()})});
  function km(a,b){var R=Math.PI/180,x=Math.sin((b[0]-a[0])*R/2),y=Math.sin((b[1]-a[1])*R/2);return 12742*Math.asin(Math.sqrt(x*x+Math.cos(a[0]*R)*Math.cos(b[0]*R)*y*y))}
  if(!navigator.geolocation||!rows.some(function(r){return r.dataset.pos}))return;
  btn.hidden=false;
  btn.addEventListener("click",function(){
    btn.disabled=true;info.textContent="Mencari lokasi Anda…";
    navigator.geolocation.getCurrentPosition(function(p){
      var me=[p.coords.latitude,p.coords.longitude];btn.disabled=false;sorted=true;
      rows.forEach(function(r){r.km=r.dataset.pos?km(me,r.dataset.pos.split(",").map(Number)):Infinity;if(r.km<Infinity){var o=r.querySelector(".gloc-d");o.textContent="± "+(r.km<10?r.km.toFixed(1).replace(".",","):Math.round(r.km).toLocaleString("id-ID"))+" km";o.hidden=false}});
      // A gerai without a pin stands with the nearest one of its kota.
      var city={};rows.forEach(function(r){var k=r.dataset.kota;city[k]=Math.min(r.km,k in city?city[k]:Infinity)});
      var at=function(r){return r.km<Infinity?r.km:city[r.dataset.kota]+.001};
      rows.sort(function(a,b){var x=at(a),y=at(b);return x===y?0:x-y}).forEach(function(r){ul.appendChild(r)});
      pick("");inp.value="";show();
    },function(){btn.disabled=false;info.textContent="Lokasi tidak terbaca. Ketik kota Anda saja."},{timeout:10000,maximumAge:300000});
  });
})()
</script>`
