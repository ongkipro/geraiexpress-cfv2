// The passwords people choose most, worldwide and in Indonesia, as `passwordProblem` compares them: lower case, letters
// and digits only. Words also stand for themselves with up to six digits around them. Bundled on purpose: a password is
// never sent to a breach service. Hand-picked, not a breach dump; add to it freely.
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  `
  123456789 1234567890 0123456789 987654321 9876543210 87654321 11223344 1122334455 112233445566 12341234 12344321
  123123123 123321123 147258369 159357456 135792468 246813579 10203040 102030405060 12121212 13131313 11112222
  1234512345 1234554321 123454321 11111111 00000000 55555555 66666666 77777777 88888888 99999999 01010101 20202020
  password passw0rd p4ssw0rd p455w0rd pass password1 admin administrator adminadmin root toor user guest test testing tester demo default
  login welcome letmein changeme secret secure security access master superman batman spiderman pokemon naruto
  qwerty qwertyuiop qwerty1234 asdfgh asdfghjk asdfghjkl zxcvbn zxcvbnm qazwsx qazwsxedc 1q2w3e4r 1q2w3e4r5t 1q2w3e4r5t6y
  1qaz2wsx 1qaz2wsx3edc zaq12wsx q1w2e3r4 q1w2e3r4t5 qweasd qweasdzxc qwer1234 asdf1234 asdfasdf abcd1234 1234abcd abcdef abcdefg
  abcdefgh abcdefghi abc123456 a1b2c3d4 a1b2c3d4e5 aa123456 aaaaaa iloveyou iloveu loveyou lovely love princess princes sunshine
  football baseball basketball liverpool barcelona chelsea arsenal manchester realmadrid juventus monkey dragon shadow
  michael jordan jessica jennifer charlie daniel ashley freedom whatever trustno1 starwars computer internet samsung
  google facebook instagram whatsapp android iphone blackberry myspace hello helloworld killer hunter ranger harley
  mustang ferrari yamaha honda suzuki toyota summer winter spring flower butterfly angel angels cookie chocolate
  katasandi katakunci kunci sandi sandiku passwordku passwordsaya rahasia rahasiaku rahasiakita rahasiabanget rahasiadong rahasianegara
  indonesia indonesiaku indonesiaraya merdeka nusantara garuda garudaku pancasila merahputih jakarta bandung surabaya semarang yogyakarta
  jogjakarta medan makassar palembang bekasi tangerang depok bogor malang denpasar bali sumatera kalimantan sulawesi papua
  bismillah bismilah bismillahirrahmanirrahim alhamdulillah alhamdulilah assalamualaikum subhanallah astagfirullah allahuakbar
  allah allahswt muhammad muhammadsaw insyaallah masyaallah islam islamku yesus yesuskristus tuhanyesus tuhan hallelujah haleluya
  sayang sayangku sayangkamu sayangmama sayangibu akusayangkamu akucintakamu cintaku cinta cintakamu cintasejati cintamu kekasih
  kangen rindu bidadari pacarku pacar istriku suamiku anakku keluarga keluargaku bahagia bahagiaselalu semangat sukses sukseselalu suksesselalu
  berkah berkahselalu lancar lancarjaya makmur majujaya sejahtera rejeki rezeki rejekilancar
  mamaku mama papaku papa ibuku ibu bapakku bapak ayah ayahku bundaku bunda mamapapa ayahibu ayahbunda ibubapak
  kucing kucingku anjing kelinci harimau macan singa naga elang komputer laptop internet telepon handphone nomorhp
  persib persija persebaya arema aremania bobotoh persibbandung timnas sepakbola bulutangkis
  andi budi agus dewi putri putra sari wati joko siti nurul rizki dian ani rina yanti eko bambang susanti
  gerai geraiku toko tokoku tokosaya warung warungku konter counter kasir kasirku pemilik owner juragan bisnis usaha usahaku
  paket paketku kurir kiriman ekspedisi ongkir resi pengiriman gudang jualan olshop onlineshop
  terserah gakadalah gaktau gatau tidaktahu lupa lupasandi lupapassword ganteng cantik gantengbanget cantikbanget bodoamat
  jangandibuka jangankepo kepo anakbaik orangbaik akuganteng akucantik akusendiri akukamu satudua satuduatiga
  satuduatigaempat duatigaempat januari februari maret april mei juni juli agustus september oktober november desember
  senin selasa rabu kamis jumat sabtu minggu
  `
    .trim()
    .split(/\s+/),
)
