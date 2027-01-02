// Kecamatan that Mengantar writes differently from the official list, or hides behind a kota of the same name (TASK-915).
// One line each: `official kecamatan|official kota|as Mengantar writes it|its kota|what to ask`, the last one only where
// `kecamatan kota` finds nothing: the search takes words, no hyphen, and gives 50 rows, so some are found only through a
// kelurahan. Every line was read at Mengantar on 2027-01-02. A kecamatan newer than Mengantar's own list has no line.
import type { Kecamatan } from "./kecamatan"

const LINES = `Adiluwih|Pringsewu|ADI LUWIH|PRINGSEWU
Airgegas|Bangka Selatan|AIR GEGAS|BANGKA SELATAN
Anam Lingkuang|Padang Pariaman|ENAM LINGKUNG|PADANG PARIAMAN
Astanaanyar|Bandung|ASTANA ANYAR|BANDUNG
Balocci|Pangkajene dan Kepulauan|BALOCCI|PANGKAJENE KEPULAUAN
Bambaira|Pasangkayu|BAMBAIRA|MAMUJU UTARA
Bambalamotu|Pasangkayu|BAMBALAMOTU|MAMUJU UTARA
Bandar Sribhawono|Lampung Timur|BANDAR SRIBAWONO|LAMPUNG TIMUR
Bandarkedungmulyo|Jombang|BANDAR KEDUNG MULYO|JOMBANG
Banjar|Banjar|BANJAR|BANJAR|mekarsari banjar;neglasari banjar;situbatu banjar
Bantargebang|Bekasi|BANTAR GEBANG|BEKASI
Baras|Pasangkayu|BARAS|MAMUJU UTARA
Batang|Batang|BATANG|BATANG|batang batang jawa tengah
Batin II Babeko|Bungo|BATHIN II BABEKO|BUNGO
Batipuah Selatan|Tanah Datar|BATIPUH SELATAN|TANAH DATAR
Baturraden|Banyumas|BATURADEN|BANYUMAS
Batu|Batu|BATU|BATU|batu batu jawa timur
Berandan Barat|Langkat|BRANDAN BARAT|LANGKAT
Bolangitang Timur|Bolaang Mongondow Utara|BOLANG ITANG TIMUR|BOLAANG MONGONDOW UTARA
Bone|Bone Bolango|BONE|BONE BOLANGO|taludaa
Bonjogpicung|Cianjur|BOJONGPICUNG|CIANJUR
Botumoito|Boalemo|BOTUMOITA|BOALEMO
Botupingge|Bone Bolango|BOTU PINGGE|BONE BOLANGO
Braja Selebah|Lampung Timur|BRAJA SLEBAH|LAMPUNG TIMUR
Bukit Santuai|Kotawaringin Timur|BUKIT SANTUEI|KOTAWARINGIN TIMUR
Bulu Taba|Pasangkayu|BULU TABA|MAMUJU UTARA
Bungoro|Pangkajene dan Kepulauan|BUNGORO|PANGKAJENE KEPULAUAN
Cermin Nan Gedang|Sarolangun|CERMIN NAN GADANG|SAROLANGUN
Cubinong|Cianjur|CIBINONG|CIANJUR
Dapurang|Pasangkayu|DAPURANG|MAMUJU UTARA
Deleng Pokhkisen|Aceh Tenggara|DELENG POKHISEN|ACEH TENGGARA
Doufo|Puncak|DOUFU|PUNCAK
Duripoku|Pasangkayu|DURIPOKU|MAMUJU UTARA
Ebungfao|Jayapura|EBUNGFAU|JAYAPURA
Ende|Ende|ENDE|ENDE|ende ende nusa tenggara timur
Gajahmungkur|Semarang|GAJAH MUNGKUR|SEMARANG
Gedongtengen|Yogyakarta|GEDONG TENGEN|YOGYAKARTA
Geureudong Pase|Aceh Utara|GEUREDONG PASE|ACEH UTARA
Gn. Bintang Awai|Barito Selatan|GUNUNG BINTANG AWAI|BARITO SELATAN
Haranggaol Horisan|Simalungun|HARANGGAOL HORISON|SIMALUNGUN
Hu'u|Dompu|HU'U|DOMPU|cempi jaya
Ilir Barat Dua|Palembang|ILIR BARAT II|PALEMBANG
Ilir Barat Satu|Palembang|ILIR BARAT I|PALEMBANG
Ilir Timur Dua|Palembang|ILIR TIMUR II|PALEMBANG
Ilir Timur Satu|Palembang|ILIR TIMUR I|PALEMBANG
IV Koto Aua Malintang|Padang Pariaman|IV KOTO AUR MALINTANG|PADANG PARIAMAN
Jaya|Aceh Jaya|JAYA|ACEH JAYA|lamno
Kambrau|Kaimana|KAMBRAW|KAIMANA
Kepetakan|Cirebon|KAPETAKAN|CIREBON
Kepohbaru|Bojonegoro|KEPOH BARU|BOJONEGORO
Kepulauan Bala Balakang|Mamuju|KEP. BALA BALAKANG|MAMUJU
Kinovaro|Sigi|KINOVARU|SIGI
Kombeng|Kutai Timur|KONGBENG|KUTAI TIMUR
Konda/Kondaga|Tolikara|KONDAGA|TOLIKARA
Kormomolin|Kepulauan Tanimbar|KORMOMOLIN|MALUKU TENGGARA BARAT
Kota Arga Makmur|Bengkulu Utara|ARGA MAKMUR|BENGKULU UTARA
Kota Kualasinpang|Aceh Tamiang|KOTA KUALA SIMPANG|ACEH TAMIANG
Koto Patamuan|Padang Pariaman|PATAMUAN|PADANG PARIAMAN
Labakkang|Pangkajene dan Kepulauan|LABAKKANG|PANGKAJENE KEPULAUAN
Lamposi Tigo Nagori|Payakumbuh|LAMPOSI TIGO NAGARI|PAYAKUMBUH
Lariang|Pasangkayu|LARIANG|MAMUJU UTARA
Laut Tawar|Aceh Tengah|LUT TAWAR|ACEH TENGAH
Lawe Sigala-Gala|Aceh Tenggara|LAWE SIGALA-GALA|ACEH TENGGARA|lawe sigala
Lingga|Lingga|LINGGA|LINGGA|lingga lingga kepulauan riau
Liukang Kalmas|Pangkajene dan Kepulauan|LIUKANG KALMAS|PANGKAJENE KEPULAUAN
Liukang Tangaya|Pangkajene dan Kepulauan|LIUKANG TANGAYA|PANGKAJENE KEPULAUAN
Liukang Tupabbiring Utara|Pangkajene dan Kepulauan|LIUKANG TUPABBIRING UTARA|PANGKAJENE KEPULAUAN
Liukang Tupabbiring|Pangkajene dan Kepulauan|LIUKANG TUPABBIRING|PANGKAJENE KEPULAUAN
Lore Peore|Poso|LORE PIORE|POSO
Lubuak Aluang|Padang Pariaman|LUBUK ALUNG|PADANG PARIAMAN
Lubuk Tarok|Sijunjung|LUBUAK TAROK|SIJUNJUNG
Malllawa|Maros|MALLAWA|MAROS
Mandalle|Pangkajene dan Kepulauan|MANDALLE|PANGKAJENE KEPULAUAN
Mataram|Mataram|MATARAM|MATARAM|mataram mataram nusa tenggara barat
Medansatria|Bekasi|MEDAN SATRIA|BEKASI
Mekarsari|Barito Kuala|MEKAR SARI|BARITO KUALA
Minasate'ne|Pangkajene dan Kepulauan|MINASA TENE|PANGKAJENE KEPULAUAN
Miomaffo Barat|Timor Tengah Utara|MIOMAFO BARAT|TIMOR TENGAH UTARA
Miomaffo Tengah|Timor Tengah Utara|MIOMAFO TENGAH|TIMOR TENGAH UTARA
Miomaffo Timur|Timor Tengah Utara|MIOMAFO TIMUR|TIMOR TENGAH UTARA
Molu Maru|Kepulauan Tanimbar|MOLU MARU|MALUKU TENGGARA BARAT
Muko-muko Bathin VII|Bungo|MUKO-MUKO BATIN VII|BUNGO|muko muko batin vii
Mustikajaya|Bekasi|MUSTIKA JAYA|BEKASI
Na IX-X|Labuhanbatu Utara|NA IX-X|LABUHAN BATU UTARA|na ix
Nirunmas|Kepulauan Tanimbar|NIRUNMAS|MALUKU TENGGARA BARAT
Pabean Cantian|Surabaya|PABEAN CANTIKAN|SURABAYA
Padang Utara|Padang|PADANG UTARA|PADANG|padang utara padang sumatera barat
Padangsidimpuan Angkola Julu|Padangsidimpuan|PADANG SIDEMPUAN ANGKOLA JULU|PADANG SIDEMPUAN
Padangsidimpuan Batunadua|Padangsidimpuan|PADANG SIDEMPUAN BATUNADUA|PADANG SIDEMPUAN
Padangsidimpuan Hutaimbaru|Padangsidimpuan|PADANG SIDEMPUAN HUTAIMBARU|PADANG SIDEMPUAN
Padangsidimpuan Selatan|Padangsidimpuan|PADANG SIDEMPUAN SELATAN|PADANG SIDEMPUAN
Padangsidimpuan Tenggara|Padangsidimpuan|PADANG SIDEMPUAN TENGGARA|PADANG SIDEMPUAN
Padangsidimpuan Utara|Padangsidimpuan|PADANG SIDEMPUAN UTARA|PADANG SIDEMPUAN
Pagelarang|Cianjur|PAGELARAN|CIANJUR
Palabuhanratu|Sukabumi|PELABUHANRATU|SUKABUMI
Pamatang Sidamanik|Simalungun|PEMATANG SIDAMANIK|SIMALUNGUN
Pamatang Silima Huta|Simalungun|PEMATANG SILIMA HUTA|SIMALUNGUN
Pangkajene|Pangkajene dan Kepulauan|PANGKAJENE|PANGKAJENE KEPULAUAN
Pasar Muaro Bungo|Bungo|PASAR MUARA BUNGO|BUNGO
Pati|Pati|PATI|PATI|pati pati jawa tengah
Pattallasang|Gowa|PATTALLASSANG|GOWA
Pedongga|Pasangkayu|PEDONGGA|MAMUJU UTARA
Pesisir Selatan|Pesisir Barat|PESISIR SELATAN|PESISIR BARAT|pesisir barat lampung
Polongbangkeng Selatan|Takalar|POLOMBANGKENG SELATAN|TAKALAR
Polongbangkeng Utara|Takalar|POLOMBANGKENG UTARA|TAKALAR
Pondokgede|Bekasi|PONDOK GEDE|BEKASI
Pondokmelati|Bekasi|PONDOK MELATI|BEKASI
Prajuritkulon|Mojokerto|PRAJURIT KULON|MOJOKERTO
Pulau-Pulau Aru|Kepulauan Aru|PULAU-PULAU ARU|KEPULAUAN ARU|wokam
Purwanegara|Banjarnegara|PURWONEGORO|BANJARNEGARA
Purworeja Klampok|Banjarnegara|PURWOREJO KLAMPOK|BANJARNEGARA
Puteri Betung|Gayo Lues|PUTRI BETUNG|GAYO LUES
Renah Pamenang|Merangin|RENAH PEMENANG|MERANGIN
Sa'dan|Toraja Utara|SA'DAN|TORAJA UTARA|malimbong
Sabangau|Palangkaraya|SEBANGAU|PALANGKA RAYA
Salupputti|Tana Toraja|SALUPUTTI|TANA TORAJA
Sarjo|Pasangkayu|SARJO|MAMUJU UTARA
Sarudu|Pasangkayu|SARUDU|MAMUJU UTARA
Sasak Ranah Pasisie|Pasaman Barat|SASAK RANAH PASISIR|PASAMAN BARAT
Seberang Ulu Dua|Palembang|SEBERANG ULU II|PALEMBANG
Seberang Ulu Satu|Palembang|SEBERANG ULU I|PALEMBANG
Segeri|Pangkajene dan Kepulauan|SEGERI|PANGKAJENE KEPULAUAN
Selaru|Kepulauan Tanimbar|SELARU|MALUKU TENGGARA BARAT
Selemadeg Barat|Tabanan|SALEMADEG BARAT|TABANAN
Selemadeg Timur|Tabanan|SALEMADEG TIMUR|TABANAN
Seradala|Yahukimo|SEREDELA|YAHUKIMO
Sianjar Mula Mula|Samosir|SIANJUR MULA MULA|SAMOSIR
Silahisabungan|Dairi|SILAHI SABUNGAN|DAIRI
Simpang Keuramat|Aceh Utara|SIMPANG KRAMAT|ACEH UTARA
Sindang Dataran|Rejang Lebong|SINDANG DARATAN|REJANG LEBONG
Sir-Sir|Kepulauan Aru|SIR-SIR|KEPULAUAN ARU|sir sir kepulauan aru
Sitelu Tali Urang Jehe|Pakpak Bharat|SITELLU TALI URANG JEHE|PAKPAK BHARAT
Sitelu Tali Urang Julu|Pakpak Bharat|SITELLU TALI URANG JULU|PAKPAK BHARAT
Sorawolio|Bau Bau|SORA WALIO|BAU-BAU|sora walio
STL Ulu Terawas|Musi Rawas|SUKU TENGAH LAKITAN ULU TERAWAS|MUSI RAWAS|ulu terawas
Sungai Beremas|Pasaman Barat|SEI BEREMAS|PASAMAN BARAT
Sungai Garinggiang|Padang Pariaman|SUNGAI GERINGGING|PADANG PARIAMAN
Tagulandang Utara|Kep. Siau Tagulandang Biaro|TAGULANDANG UTARA|KEPULAUAN SIAU TAGULANDANG BIARO|minanga tagulandang
Tagulandang|Kep. Siau Tagulandang Biaro|TAGULANDANG|KEPULAUAN SIAU TAGULANDANG BIARO|bahoi
Talaga Jaya|Gorontalo|TELAGA JAYA|GORONTALO
Tanimbar Selatan|Kepulauan Tanimbar|TANIMBAR SELATAN|MALUKU TENGGARA BARAT
Tanimbar Utara|Kepulauan Tanimbar|TANIMBAR UTARA|MALUKU TENGGARA BARAT
Tanjuang Baru|Tanah Datar|TANJUNG BARU|TANAH DATAR
Tegal Barat|Tegal|TEGAL BARAT|TEGAL|tegal barat tegal jawa tengah
Telagasari|Karawang|TALAGASARI|KARAWANG
Tigalingga|Dairi|TIGA LINGGA|DAIRI
Tikke Raya|Pasangkayu|TIKKE RAYA|MAMUJU UTARA
Tomilito|Gorontalo Utara|TOMOLITO|GORONTALO UTARA
Tompobulu|Maros|TOMPU BULU|MAROS
Tondong Tallasa|Pangkajene dan Kepulauan|TONDONG TALLASA|PANGKAJENE KEPULAUAN
Tuminting|Manado|TUMINITING|MANADO
Ujungberung|Bandung|UJUNG BERUNG|BANDUNG
Ulu Moro'o|Nias Barat|ULU MORO'O|NIAS BARAT|ulu moro nias barat
VII Koto Padang Sago|Padang Pariaman|PADANG SAGO|PADANG PARIAMAN
Wari/Taiyeve II|Tolikara|WARI|TOLIKARA
Warwarbomi|Raja Ampat|WARWABOMI|RAJA AMPAT
Wermaktian|Kepulauan Tanimbar|WER MAKTIAN|MALUKU TENGGARA BARAT
Wua-Wua|Kendari|WUA-WUA|KENDARI|wua wua kendari
Wuar Labobar|Kepulauan Tanimbar|WUAR LABOBAR|MALUKU TENGGARA BARAT
Wunim|Tolikara|WUNIN|TOLIKARA
Wusama|Yahukimo|WUSUMA|YAHUKIMO`

export interface Spelling extends Kecamatan { ask: string[] }
let map: Map<string, Spelling> | undefined
/** How Mengantar writes this kecamatan and what finds it; undefined when the official name does. */
export const spellingOf = (k: Kecamatan): Spelling | undefined =>
  (map ??= new Map(
    LINES.split("\n").map((line) => {
      const [name = "", city = "", theirs = "", theirCity = "", ask] = line.split("|")
      return [`${name}|${city}`, { name: theirs, city: theirCity, ask: ask?.split(";") ?? [`${theirs} ${theirCity}`.toLowerCase()] }]
    }),
  )).get(`${k.name}|${k.city}`)
