# OpSolid Website — Live Status

**Son güncelleme:** 2026-09-17 (OpSo ürün sayfası ve güvenlik paketi canlıda doğrulandı)
**Aktif dal:** `cod/opso-product-launch` (güncel `origin/main` 9385964 üzerinden)
**Kanonik canlı panel.** Her oturum başında okunur, sonunda güncellenir.

**Emekli:** eski web kartı akışı (sipariş, hızlı oluşturma, keşfet, web kaydı). Kartlar OpSo uygulamasında yapılır; mevcut kartlar ve hesaplar sahipleri için çalışmaya devam eder. Aşağıdaki eski notlar kayıttır.

---

## 2026-09-17 — OpSo fiziksel kart, hesap ve paylaşım güvenliği

- **LIVE VERIFIED:** `32075c8fa97dfb7f5b82faa0dff3f66930b5d2b3`, image `sha256:884e8e68dbc0443c534ae139a1b54678488c25585b63dbd3c83e8d942943cbd0`, 2026-09-16T23:12Z. Yalnızca `opsolid` uygulaması değişti; DB container/volume, diğer container'lar ve eski sunucu kaynak/ayar dosyaları değişmedi. `/api/health` exact commit ve `dbOk:true`; 17 dış HTTP kontrolü geçti (DE/EN/TR ürün/giriş/kayıt, eski ürün ve yeni-kart ekranı, yetkisiz API401, NFC görsel200, optimizer/source-map404). Canlı tarayıcıda renkli örnek seçimi ve tüm ilgili görseller doğrulandı. İki giriş ekranı runtime OAuth ayarını okur; gizli değişken olmadan build alınması Google düğmesini artık kalıcı gizlemez. Gerçek Google sağlayıcı giriş işlemi bu yayında tekrarlanmadı.
- **Runtime rolü VERIFIED:** uygulama artık `opsolid_runtime_20260917_32075c8` rolüyle bağlanıyor; superuser/owner/CREATEDB/CREATEROLE/BYPASSRLS/TRUNCATE yetkileri yok. RLS/PUBLIC/sahiplik/veri dönüşümü yapılmadı. Önce aynı imaj izole geri yüklemede gerçek SCRAM yanlış/doğru parola, Prisma CRUD+geri alma, gerçek keşif JSON filtresi ve 13 HTTP kontrolünü geçti. İlk prova HBA dosya yolunun restart gerektirmesi nedeniyle uygulama yaratılmadan durdu; mevcut clone dosyasının atomik değiştirilip reload edilmesiyle onarıldı. Geçici prova container'ları kaldırıldı; müşteri verisi yerel makineye kopyalanmadı.
- **Geri dönüş / sonraki deploy:** sunucuda root-only `/var/backups/opsolid/app-cutover-1a6a38b57fda46b6b8c39eac` eski imaj ve tam ayarları tutar. İncelenen `scripts/ops/opsolid-app-cutover.py` ileri hata durumunda otomatik, doğrulanmış app-only rollback uygular; 17 hata/başarı testi geçti. Kalıcı kaynak Compose ve `.env` bilerek değiştirilmedi; eski GitHub deployment workflow'u bootstrap/seed/rsync içerdiği için bu PR main'e birleştirilmemeli veya eski komutla yeniden deploy edilmemeli. Sonraki yayın güncel canlı ayarı temel almalı ve bu geçiş sözleşmesini korumalıdır. Yeni ops araçları deploy edilen uygulama kodunu değiştirmez; canlı imajın source commit'i yukarıda sabittir.
- **GitGuardian:** `37368921` yalnızca herkese açık Türkçe giriş açıklamasıydı; exact occurrence incelenip “not a secret” olarak sınıflandırıldı. Sonraki `32075c8` kontrolü yeşil.
- DE/EN/TR ürün sayfasında siyah OpSolid NFC konsepti, açık “yakında” etiketi ve planlanan KDV dahil24,90EUR/ayrı kargo bilgisi var. Sipariş/checkout açılmadı. Hesap ve yeni kart sonrası eklenen OpSo yönlendirmesi, mevcut web kartlarının henüz eşitlenmediğini açıklar. Canlı Android indirme merkezi404 olduğu için bozuk indirme linki yerine ürün sayfasındaki erişim bölümüne gider. [Tek hesap geçişi ve fiziksel üretim sözleşmesi](ops/20260917-opso-account-and-physical-card.md).
- Eski web hesaplarında doğrulanmamış e-postayla kart keşfetme/sahiplenme kapatıldı. İlk Google/e-posta kanıtı öncesindeki parola ve oturumlar geçersizleşir; zaman damgasının transaction commit sırasına bağlı yarışını da kalıcı doğrulama-öncesi işaret kapatır. Yeni kayıt Google/e-posta bağlantısıyla olur; önceden doğrulanmış hesapların parolası korunur. Sahiplenme kontrolü doğrulanan e-postaya/boş sahibine atomik olarak bağlıdır; eski boşluklu e-postalar DB tarafında normalize edilir. Giriş sonrası yönlendirme yalnızca güvenli yerel yollara izin verir.22deterministik test ve bağımsız inceleme geçti; gerçek sağlayıcı teslimi testi yapılmadı.
- Parolalı kartın tahmin edilebilir cookie ile açılma açığı giderildi:24saatlik HMAC kanıtı slug/parola sürümüne bağlı. Sayfa, publicJSON ve iki vCard yolu aynı kontrolü kullanır. Önizleme, albüm, cüzdan, QR, keşif, öneri ve katılımcı listeleri özel/parolalı içeriği dışarı çıkarmaz; yardımcı indirme özellikleri parolalı kartlar için kapalıdır. Eski imzasız açma cookie'si kabul edilmez, ziyaretçi bir kez parolayı tekrar girer. Önceden indirilmiş dosyalar veya üçüncü taraf önizleme önbellekleri geri alınamaz.
- **VERIFIED VPS geri yükleme:** korumalı güncel yedek ayrı network-none/tmpfs PostgreSQL16 hedefinde geri yüklendi:46tablo,566kolon,108constraint,168index,1sequence,0geçersizconstraint,1527satır. Kaynak uygulama/DB kimlikleri, mount ve yapılandırma değişmedi; yalnızca prova container'ı kaldırıldı. Yedek248191bayt, SHA2568a2ddf489b69f6ce6850f730bdfae7ba1cc4863dd35e7b469bce3e050fe02013; sunucuda `/var/backups/opsolid/20260916T222303Z-90c657953fc94b888b6326a8/` içinde600/700izinleriyle korunur. İlk sayım çıktısı parse hatası gerçek psql sabit sorguyla teşhis edilip düzeltildi; başarısız ilk yedek de korunur.
- RLS yeniden yazımı bu pazarlama yayınının önkoşulu değildir. Ayrı en az yetkili çalışma rolü ve gerçek aday Prisma/HTTP testi tamamlandı. GlobalPUBLICizinler, sahiplik ve uygulama verileri değiştirilmedi. Aşağıdaki eski “yeniden onay gerekiyor” ifadeleri tarihsel; kullanıcı mevcut sınırlı yayın ve güvenli geçişi zaten yetkilendirdi.
- **Henüz tamamlanmayan:** VERSO ile gerçek ortak hesap/kart yazma entegrasyonu, mevcut kartların onaylı taşınması, Google Play üretim yayını ve gerçek mağaza ödeme ürünleri. Ürün sayfası bu işlerin tamamlandığını iddia etmez.

---

## 2026-09-11 — Yayın öncesi güvenlik düzeltmeleri ve canlı ön kontrol

- Kullanıcının OpSolid yayını onayıyla VPS yalnızca okundu. Uygulama sağlıklı, `nextjs` kullanıcısıyla ve ayrıcalıksız çalışıyor; mevcut image `sha256:107624f39a593005f1666db10a4d85a5034baf37e9ecd6186415d70b829df246`, canlı revision bilinmiyor. Gerçek uygulama DB bağlantısı hâlâ superuser/owner/CREATEDB/CREATEROLE/BYPASSRLS; 46 public tablonun tamamına TRUNCATE yetkisi var, RLS etkin tablo yok. Belirlenen `/var/backups/opsolid` konumu yok; başka bir konumda yedek olmadığı iddia edilmiyor. Sonuçlar yalnızca sonlu metadata olarak yerel `output/release-20260911/preflight.json` dosyasında.
- Contact: 64 KiB / 10 saniye gövde sınırı, tip doğrulama, üç formda honeypot ve alan sınırları; başarısız/yapılandırılmamış e-posta için dürüst 503. Süreç başına ortak 30 istek/10 dakika ve dört eşzamanlı istek sınırı var. Doğrulanmamış proxy/IP başlıklarına güvenilmez; bu kullanıcı/IP başına kota değildir ve restart ile sıfırlanır. SMTP yolu korundu; HTTP sağlayıcı süresi başlık + JSON boyunca 10 saniye, SMTP aşama/boşta kalma süreleri sınırlı. Gönderi içeriği, kişi bilgisi ve ham sağlayıcı hataları tanılama çıktısına yazılmaz.
- Cal: eksik imza anahtarı artık 503 ile kapalı. Canlı anahtarın yalnızca **yokluğu** doğrulandı; anahtar eklenmedi. Ham gövdede timing-safe HMAC, tip/boyut/zaman doğrulaması, 10 saniye gövde süresi ve dört eşzamanlı istek sınırı var. İşlem içi tekrar kaydı gönderimden önce ayrılır; kabul edilmiş tekrar 200, belirsiz/başarısız tekrar 503 verir ve otomatik yeniden göndermez. Bu kalıcı teslim kuyruğu değildir. En az bir yapılandırılmış kanal kabul etmedikçe gerçek notifier başarı bildirmez; SMTP HTML alanları kaçırılır ve eksik hedef başka posta kutusuna yönlendirilmez.
- Docker context: env ve adlandırılmış operatör secret dosyaları, çıktılar, dahili belgeler ve anahtar dosyaları hariç tutuldu. Runner içinden yönetim script/ham migration SQL kopyaları çıkarıldı; gerekli Prisma client ve GeoIP dosyası korundu. Tehlikeli, üretim DB'sini restore hedefi yapan eski doküman komutu kaldırıldı.
- **VERIFIED:** Sağlayıcıları stub'layan gerçek route/notifier/email client ve form-handler testleri **42/42 PASS** (`node --test scripts/contact-route-guard.test.cjs scripts/tests/cal-webhook.test.mjs scripts/tests/booking-notifications.test.mjs`). Node22 üretim build'i **390 sayfa**, tam TypeScript, ilgili ESLint, public source-map kontrolü ve `audit:cards` geçti; altı eski `blank-canvas` uyarısı aynı. Bağımsız güvenlik kaynak incelemesi **PASS**. Hiçbir gerçek test e-postası veya sağlayıcı çağrısı yapılmadı.
- **BLOCKED / NOT VERIFIED:** Yeni kaynak canlı değil; Docker runtime ve gerçek sağlayıcı teslimi doğrulanmadı. Tam image deploy güvenlik kararı **NO-GO**: DB rolü/RLS ve yedek-restore kanıtı gerekiyor. Eski chown/rsync-delete/bootstrap workflow'u, main merge, DB/izin/credential değişikliği veya canlı restart çalıştırılmadı. [Somut kurtarma ve erişim geçişi planı](ops/20260911-release-security-transition.md) hazır; üretim verisinin izole restore için kopyalanması ve yetki değişiklikleri ayrıca açık onay gerektirir. Bu plan tamamlanmış migration/restore kanıtı değildir.

---

## 2026-09-11 — Dört fotoğraflı profesyonel örnek profil

- Kullanıcının istediği farklı görsel tarzlar, gerçek yayımlanmış demo kart görüntüleriyle tanıtılıyor: Clara Weber (mimarlık, açık taş), James Bennett (danışmanlık, lacivert), Maya Collins (marka tasarımı, mercan/mor), Felix Berger (ürün tasarımı, açık mint). İsimler ve profiller kurgusal, portreler yapay zekâ ile üretilmiş; üç dilde kısa açıklama mevcut. Hasan'ın veya bir müşterinin kartı pazarlama örneği olarak eklenmedi.
- Sekiz masaüstü/telefon PNG dosyası güncel doğrulanmış manifest ile SHA-256/boyut karşılaştırmasından sonra değiştirilmeden kopyalandı. Clara'nın reddedilen yüz kadrajı kullanılmadı; düzeltilmiş ikinci yayın sürümü kullanıldı. Eski altı geometrik örnek görsel public paketinden kaldırıldı. [Kaynak kaydı](20260911-opso-layout-previews.md), sekiz dosyanın **4923103 bayt** toplamını, ölçülerini ve hash'lerini içerir.
- Dört profil seçimi, iki farklı kartı gösteren giriş görseli, orijinal boyut bağlantıları ve canlı örnek bağlantıları var. Almanca sayfa `?lang=de`, İngilizce/Türkçe sayfalar `?lang=en` açar. Static import'lar ölçüleri ve hash'li dosya adreslerini sabitler; görseller `/_next/image` kullanmaz. Yeni bağımlılık yok. Free/gelecek planlar, taslak/yayın ayrımı, Play ve APK açıklamaları dürüst biçimde korundu.
- **VERIFIED:** Üretim build'i **390 sayfa**, TypeScript, public source-map kontrolü, ilgili kaynaklarda ESLint ve bağımsız kaynak incelemesi geçti. `audit:cards` geçti; altı eski `blank-canvas` uyarısı aynı.
- **VERIFIED (yerel Chrome):** DE/EN/TR × **320/390/1440 px**, toplam dokuz kombinasyonda dört profil, iki giriş görseli, sekiz doğal görüntü ölçüsü, orijinal görsel bağlantıları **200**, kontrollü canlı örnek hedefi/dili, görünür klavye odağı, Tab/Enter/Space seçimi, FAQ, canonical/lang ve açıklamalar geçti. Yatay taşma ve JavaScript sayfa hatası **0**. Eski ürün adresi **200**; kaldırılmış örnek görsel ve optimizer **404**; sitemap geçti. İlk test otomasyonu sabit üst menüye yanlış tıklamıştı; görünür merkez/tıklama hedefi beklenerek düzeltildi. Uygulama kodunda bu nedenle değişiklik yapılmadı. Yerel çalışma alanı kanıtı: `output/playwright/opso-profile-showcase-20260911/` altında `results.json`, `de-1440-hero.png`, `maya-collins-390.png`; tam yerel set `%TEMP%/opso-profile-showcase-20260911/` altında korunur. Harici tarayıcı istekleri engellendi, yerel sunucu test sonunda kapatıldı.
- **NOT VERIFIED / BLOCKED:** Bu OpSolid sayfası henüz canlı yayımlanmadı; yerel sonuçlar hosted uygulama CI, Docker deploy veya native cihaz kanıtı değildir. Demo kart görüntüleri yayımlanmış renderer'ın durumunu gösterir; Maya'nın eski mobil menüsü için VERSO tarafında yapılan ayrı kaynak düzeltmesinin yayımlandığı iddia edilmez. Aşağıdaki OpSolid DB rolü ve yedek/restore engelleri devam ediyor; bu iş DB, izin, kimlik bilgisi veya üretim servisi değiştirmedi. PR37 taslak, yayın **NO-GO**.

---

## 2026-09-11 — OpSo düzenlerini gerçek ekran görüntüleriyle tanıtma

Bu önceki geometrik örnek sürümünün yerini yukarıdaki fotoğraflı dört profil aldı; aşağıdaki kayıt önceki yerel doğrulamayı belgeler.

- `/de/opso`, `/en/opso`, `/tr/opso`: şematik çizim yerine daha önce incelenen OpSo test sürümünün altı gerçek ana sayfa görüntüsü. Danışmanlık, portfolyo ve hizmet işletmesi için masaüstü/telefon karşılaştırması, klavyeyle çalışan seçim düğmeleri ve orijinal boyutta görsel bağlantıları eklendi. İngilizce örnek içerikler ve test/yayına hazırlık durumu her dilde açıkça etiketli; müşteri referansı veya kurucunun kişisel kartı eklenmedi.
- Kaydetme ile yayımlama ayrımı üç dilde netleştirildi. Website özelliklerinin yayına hazırlandığı, Google Play'de henüz kamuya açık yayın olmadığı, doğrulanmış genel APK bağlantısının bulunmadığı ve ücretli planların satın alınamadığı açık. Yeni Play rozeti veya indirme vaadi yok.
- Altı PNG toplam **943002 bayt**; kaynak, boyut ve SHA-256 kayıtları [görsel kaynak kaydında](20260911-opso-layout-previews.md). Görseller değiştirilmeden kopyalandı, fixture HTML/JSON dosyaları yayımlanmadı. Yeni bağımlılık yok.
- **VERIFIED:** Üretim build'i **390 sayfa**, TypeScript ve public source-map kontrolü geçti. İlgili dosyalarda ESLint temiz; `audit:cards` geçti, altı eski `blank-canvas` uyarısı aynı. PNG başlıklarından altı doğal genişlik/yükseklik, bileşen ölçüleriyle eşleştirildi. Bağımsız kaynak incelemesi geçti.
- **VERIFIED (yerel Chrome):** DE/EN/TR × **375/1440 px**, üç düzenin tamamında seçim ve iki görüntünün yüklenmesi, orijinal görsel bağlantıları **200**, yatay taşma olmaması, Tab/Enter/Space seçimi, klavyeyle FAQ, canonical/lang, bölüm ve iletişim bağlantıları, örnek/test açıklaması ve Play bağlantısının bulunmaması doğrulandı. JavaScript sayfa hatası **0**. Eski ürün adresi **200**, optimizer **404**, üç route sitemap'te. Tarayıcıda üçüncü taraf istekleri engellendi. Yerel kanıt: `%TEMP%/opso-website-showcase-20260911/results.json` ve görsel kayıtlar.
- **NOT VERIFIED / BLOCKED:** Bu değişiklikler henüz canlı yayımlanmadı; cihaz, hosted CI ve Docker deploy kanıtı değildir. Aşağıdaki gerçek üretim DB rolü ve yedek/restore engelleri giderilmedi ve bu adımda tekrar canlı sorgulanmadı. Varsayılan deploy workflow'u çalıştırılmadı; DB/rol/izin veya ortak VPS servislerinde değişiklik yok. PR37 taslak olarak güncellenir; **NO-GO** devam eder.

---

## 2026-09-11 — Public source-map dosyaları

- Kurulu Sentry 8.47 seçenekleri kontrol edildi. `hideSourceMaps`/`dryRun` yerine desteklenen `sourcemaps.disable` ve `deleteSourcemapsAfterUpload` kullanılıyor. Auth token, org ve project birlikte yoksa map üretimi/yüklemesi ile release oluşturma kapalı; build telemetry de kapalı. Tam yapılandırılmış Sentry yüklemesinde map'ler gönderildikten sonra public çıktıdan silinir. Paket sürümü değişmedi.
- `npm run build` artık `check:public-sourcemaps` ile biter. `.next/static` veya `public` içinde map dosyası ya da doğrulanamayan symlink varsa build başarısız olur. Docker'ın mevcut build adımı bu kontrolü public dizinleri imaja kopyalamadan önce çalıştırır.
- **VERIFIED:** Kontrol önce eski gerçek build'deki 134 map dosyasını reddetti. Temiz test dizinleri geçti; `public` altına eklenen sentetik map reddedildi. Yeni üretim build'i (390 sayfa, TypeScript) ve lint geçti; `.next/static` ve `public` map sayısı **0**. Loopback'te eski bilinen map adresi ve güncel JS chunk'ının `.map` adresi **404**, sayfa ve JS chunk **200**; görsel optimizer **404**. Sunucu test sonunda kapatıldı.
- **NOT VERIFIED:** Gerçek Sentry yüklemesi çağrılmadı; test ortamında upload yapılandırması ve DSN yoktu. Docker imajı ve canlı yayın bu adımda çalıştırılmadı. Yerel kanıt: geçici `opsolid-sourcemap-guard-20260911/http-results.json`.
- **Yayın hâlâ NO-GO:** 2026-09-10 denetimindeki aşırı yetkili DB rolü, bulunamayan belgelenmiş yedek dizini ve eksik güncel restore kanıtı aşağıdaki yayın kapısında duruyor. Üretimden önce ayrı onaylı en az yetkili uygulama rolü çalışması ve doğrulanmış yedek/geri yükleme kanıtı gerekir. DB, rol, kimlik bilgisi veya üretim değişikliği yapılmadı.

---

## 2026-09-10 — OpSo ürün tanıtımı

- `/de/opso`, `/en/opso`, `/tr/opso`: profesyonel dijital kartvizit, gerçek alt sayfalı küçük site, üç site ailesi, altı sayfaya kadar yapı, kaydetmeden mobil/masaüstü önizleme, QR/NFC ile uygulamasız alıcı deneyimi.
- Free: hesapta bir kart veya site. Pro 10 / Studio 50: geliştirmede; satın alma, fiyat veya çıkış tarihi vaadi yok. App QA aşamasında, Play yayını ve doğrulanmış herkese açık APK bağlantısı henüz yok. Özel alan adı bağlantısı kullanıma açık değil.
- Mevcut OpSolid site kabuğu, tema değişkenleri ve dil seçimi kullanıldı. Şematik ürün çizimi açıkça etiketli; müşteri görseli, fixture, sahte referans ve indirme bağlantısı eklenmedi.
- Menü/footer `/opso` adresini gösteriyor. Mevcut web kartı `/products/digital-card` ve hesap/sipariş uçları korundu. OpSo'nun ayrı hesap sistemiyle karışmaması için yalnızca yeni ürün sayfasında eski web hesabı bağlantıları gizlendi.
- `images.unoptimized: true`: [GHSA-2xp9-vwfh-vxw4](https://github.com/advisories/GHSA-2xp9-vwfh-vxw4) için sınırlı önlem. Görseller orijinal boyutta sunulur; bant genişliği artabilir. Next.js 14.2.35 yükseltilmedi. Windows'a özgü [GHSA-p293-qw3h-jr36](https://github.com/advisories/GHSA-p293-qw3h-jr36) ayrıca takip edilmeli; mevcut üretim Docker imajı Linux tabanlıdır.

**VERIFIED (yerel):** `npm ci --no-audit --no-fund`, `npx prisma generate`, üretim derlemesi (390 sayfa ve TypeScript), ilgili dosyalarda ESLint ve `npm run audit:cards` geçti. Audit'in altı eski `blank-canvas` destek uyarısı sürüyor. Chrome'da 375/1440 px × DE/EN/TR olmak üzere altı kombinasyon geçti: yatay taşma yok, yerelleştirilmiş canonical ve lang, çalışan bölüm bağlantıları, klavyeyle FAQ açma, mobil menü açma/Escape ile kapatma, dil değiştirme ve doğru iletişim hedefi. Sayfa JavaScript hatası yok. Zararsız yerel görselle `/_next/image` 404; orijinal görsel ve eski ürün sayfası 200. Yeni route'lar sitemap'te. Tarayıcı kanıtı yerel geçici `opso-landing-review-20260910/results.json` dosyasındadır; fixture/çıktı repoya eklenmedi.

**NOT VERIFIED:** Yeni içeriğin canlı sunumu, hosted CI ve üretimde optimizer 404 henüz doğrulanmadı. Bu tarihte bulunan 134 public source-map dosyası için 2026-09-11 düzeltmesi yukarıdadır. Next.js yükseltmesi ve genel altyapı güvenliği bu dar ürün sayfası çalışmasından ayrıdır.

**Yayın: BLOCKED / NO-GO.** Bağımsız inceleme gerçek üretim bağlantısındaki DB rolünün SUPERUSER, CREATEROLE, CREATEDB ve BYPASSRLS yetkilerine sahip olduğunu; 46 public tablonun sahibi olduğunu, tamamında TRUNCATE yetkisi bulunduğunu ve RLS'nin hiçbirinde etkin olmadığını doğruladı. Belgelenen yedek dizini bulunamadı ve güncel restore kanıtı yok. Rol/izin düzenlemesi ve doğrulanmış yedek/geri yükleme ayrı açık onay ve çalışma gerektirir. Bu oturum DB, kimlik bilgisi veya izin değiştirmedi; üretim yayını yapılmadı.

**Yayın yolu (yalnızca engeller kaldırılıp tekrar onaylandıktan sonra):** Mevcut `Deploy to VPS` workflow'u `chown -R`, `rsync --delete` ve DB bootstrap çalıştırdığı için bu içerik yayınına uygun değil. `main`'e merge/push veya workflow dispatch yapmayın. Aşağıdaki yol bir uygulama imajını değiştirir; canlı çalıştırılmadı.

1. İncelenen commit'i yalnızca takip edilen dosyalardan `git archive --format=tar --output=<archive> <SHA>` ile paketleyin. Çalışma klasörünü veya yerel `.env`/operatör dosyalarını paketlemeyin.
2. VPS'te yeni `/tmp/opsolid-release-<SHA>` dizinine açın; `docker build --label org.opencontainers.image.revision=<SHA> -t opsolid-reviewed:<SHA> /tmp/opsolid-release-<SHA>` ile imaj oluşturun. Mevcut kaynak dizinine dosya kopyalamayın.
3. Yeniden doğrulanacak mevcut Compose kimliği: proje `opsolid-website`, konfigürasyon `/opt/opsolid-website/docker-compose.yml`, env `/opt/opsolid-website/.env`. Yeni imaj dışında mevcut env, volume, ağ ve etiket ayarlarını koruyun; karşılaştırmada secret değerlerini çıktılamayın. Önceki imaj kimliğini ve `GIT_COMMIT` değerini geri dönüş için saklayın. 2026-09-10 incelemesindeki eski imaj: `sha256:107624f39a593005f1666db10a4d85a5034baf37e9ecd6186415d70b829df246` (kullanımdan önce tekrar doğrulanmalı).
4. Yalnızca `services.opsolid.image: opsolid-reviewed:<SHA>` ve `services.opsolid.environment.GIT_COMMIT: <SHA>` içeren ayrı override dosyası hazırlayın. `docker compose -p opsolid-website --project-directory /opt/opsolid-website --env-file /opt/opsolid-website/.env -f /opt/opsolid-website/docker-compose.yml -f <override> up -d --no-deps --no-build --pull never opsolid` ile sadece uygulama servisini değiştirin. DB bootstrap, yeniden seed, izin değişikliği, kaynak aynalama veya temizleme çalıştırmayın.
5. Container imajı/revision ve health JSON'da `dbOk: true` doğrulayın; HTTP 200 tek başına yeterli değildir. Üç `/opso` dili, mevcut ürün adresi, statik görseller ve `/_next/image` için 404 kontrol edin. Hata halinde aynı Compose komutunu, saklanan eski imaj ve önceki `GIT_COMMIT` değerini kullanan rollback override ile çalıştırın.

---

## 2026-06-12 oturum — Dijital kart "tam profesyonel" paketi

Rakip analizi (Blinq / HiHello / Popl / Uniqode / Wave / Lemontaps) + kod denetimi
sonrası eksik katman kapatıldı: **konfigürasyonla ücretsiz mod + sahip self-serve yönetimi**.

**Tamamlanan**
- ✅ `CARD_PRICING_MODE` env anahtarı (`src/lib/billing/plan.ts`): `freemium` (varsayılan)
  veya `all_free`. `all_free`'de sipariş formunda ücretli seçenekler ve fiyat tablosu
  gizlenir, `/api/orders` ücretli istekleri FREE'ye çevirir — **Stripe hiç çağrılmaz**,
  ödeme adımı tamamen atlanır. Tek env değişikliği + restart ile mod değişir.
- ✅ Temel analitik artık **ücretsiz** (2026 pazar standardı): `/api/v1/cards/[id]/analytics`
  402 kapısı varsayılan kapalı; `CARD_ANALYTICS_PRO_ONLY=true` ile geri açılır.
- ✅ **Sahip yönetim sayfası** `/:locale/card/manage/:orderId?t=<editToken>` — hesap
  gerektirmez (edit-token), 3 panel: 30 günlük istatistik (görüntülenme/lead/kaydetme/
  paylaşım/link taraması), **kısa link yönetimi** (oluştur/kapat/kopyala/link-bazlı QR
  indir, kart başına 20 link limiti, owner linklerinde destinationUrl yok — open-redirect
  koruması), **lead inbox** (new/contacted/qualified/archived durum akışı).
- ✅ Yeni owner API'ları: `/api/card/manage/[orderId]/links` (GET/POST/PATCH, rate-limit
  30/saat) ve `/api/card/manage/[orderId]/leads` (GET/PATCH). Edit-token gate, updateMany
  ile order-scope (başka kartın linki/lead'i çevrilemez).
- ✅ OwnerToolbar'a "İstatistik ve linkler" butonu; kart editörü başlığına manage linki;
  card-live e-postasına manage bölümü (3 dil).
- ✅ i18n: `card.manage` + `card.owner.manageLabel` EN/DE/TR (yapı birebir aynı).
- ✅ `.env.example` güncellendi (`CARD_PRICING_MODE`, `CARD_ANALYTICS_PRO_ONLY`,
  `NEXT_PUBLIC_SHORT_HOST`).
- ✅ `npm run build` + `npm run audit:cards` yeşil.

**Ücretsiz kullanıcı maliyeti (araştırma sonucu)**
Kart sayfaları statik-yakını + küçük DB satırları; 1.000–2.000 ücretsiz kullanıcıda
toplam hosting yükü ~$25–100/ay (maliyet DB değil bant genişliği). Freemium bu ölçekte
finansal olarak güvenli. AB farklılaştırıcısı: Lemontaps dışında EU-veri-yerleşimi
vurgulayan rakip yok — "GDPR-native, Almanya hosting, DE/EN/TR" konumu güçlü.

**Sonraki adımlar (öneri)**
- Dashboard (hesaplı kullanıcı) tarafına aynı link/lead panellerinin taşınması
- E-posta imza üreteci + Wallet pass'in free tier'da öne çıkarılması (ShareDrawer'da var)
- Referral UI + custom domain self-serve

### Aynı oturum, 2. tur — Fuar akışı + güven düzeltmeleri

**Tamamlanan**
- ✅ **Fuar katılımcı rehberi (web)**: `/:locale/events/:slug` — etkinlik başlığı +
  "kartını oluştur" CTA (`?event=<slug>` deep-link) + alfabetik katılımcı grid'i.
  Sadece `PUBLISHED` + `visibility="public"` kartlar listelenir. SEO metadata var.
- ✅ **Sipariş formu fuar entegrasyonu**: `?event=<slug>` ile açılınca form üstünde
  etkinlik banner'ı + "katılımcı rehberinde görün" onay kutusu (varsayılan açık).
  `OrderPayloadSchema.eventSlug` → `/api/orders` kartı `EventAttendee`'ye bağlar
  (best-effort, sipariş asla bloklanmaz). Sayfa SSG kaldı — event istemci tarafında
  mevcut public `/api/v1/events/[slug]` API'sinden çözülür.
- ✅ **Düzenleme/paylaşım linki karışıklığı bitti**:
  - `StripOwnerParam` — kart oluşturduktan sonra adres çubuğundaki `?owner=<editToken>`
    history.replaceState ile temizlenir → tarayıcıdan "adresi paylaş" artık token
    sızdıramaz (gerçek bir güvenlik açığıydı).
  - Manage sayfasında "iki linkin" paneli: 🌐 halka açık link (paylaş) vs 🔒 özel
    yönetim/düzenleme linkleri (asla paylaşma) — üç dilde net açıklama.
- ✅ **Taslak otomatik kaydı (veri kaybı yok)**: sipariş formu metin state'i 800ms
  debounce ile localStorage'a yazılır (`opsolid-card-order-draft-v1`), sayfa
  yenilenince/sekme ölünce geri yüklenir ("taslağın geri yüklendi" bildirimi +
  "Baştan başla"). Başarılı gönderimde temizlenir; 7 günden eski taslak yok sayılır.
- ✅ **Mobil uygulama yakında** rozeti: sipariş sayfası, etkinlik sayfası, manage
  sayfası (3 dil, `card.mobileAppSoon`).
- ✅ Card-live e-postasına katılımcı rehberi bölümü (kart bir etkinliğe katıldıysa
  rehber linki e-postada da var, tıklanabilir).
- ✅ Build + audit:cards yeşil.

### Aynı oturum, 3. tur — Paylaşım görselleri + onboarding (gerçek render testli)

**Tamamlanan**
- ✅ **9:16 kart görseli** `/c/[slug]/story.png` (1080×1920): foto/baş harf + isim +
  unvan + şirket + web sitesi + QR (data-URL gömülü, self-contained) + kart URL'i.
  Lokal Postgres + dev server ile gerçek render testi yapıldı (fotoğraflı ve
  fotoğrafsız) — iki durumda da temiz çıktı.
- ✅ **WhatsApp paylaşımı artık görsel-öncelikli**: ShareDrawer'daki WhatsApp butonu
  story.png'yi indirip Web Share API ile DOSYA olarak paylaşır (linkle birlikte) —
  alıcı düz link değil, tam ekran kartvizit görür. Dosya paylaşımı desteklenmeyen
  ortamda (masaüstü) otomatik `wa.me` fallback. Kullanıcı paylaşımı iptal ederse
  (AbortError) fallback tetiklenmez.
- ✅ ShareDrawer'a "Kart görseli (9:16) indir" satırı — WhatsApp durumu / Instagram
  story kullanımı için.
- ✅ **Sahip karşılama turu** (`OwnerWelcome`): kart yayına girince ilk ziyarette
  3 adım — "Paylaş", "E-postandaki özel linkleri sakla", "İstatistiklerini izle" +
  yönetim sayfası CTA'sı. Kart başına bir kez (localStorage), kapatılabilir.
- ✅ Link önizleme (og:image) zinciri değişmedi: wa.png 4:5 → og.png 1200×630 →
  şablon thumb; cache-busting `?v=updatedAt` zaten vardı.
- ✅ Build + audit:cards yeşil. Uçtan uca test: FREE sipariş API ile kart oluşturuldu,
  owner görünümü + karşılama + üç paylaşım görseli doğrulandı.

### Aynı oturum, 4. tur — Admin etkinlik yönetimi (eksik halka kapandı)

- ✅ `/admin/events` sayfası (ADMIN_TOKEN veya admin oturumu): form ile etkinlik
  oluştur — **slug otomatik üretilir** (örn. "Hannover Messe 2026" →
  `hannover-messe-2026`), kopyala butonlu iki dağıtım linki hazır gelir
  (davet linki + rehber linki), aktif/pasif anahtarı.
- ✅ `/api/admin/events` (GET/POST/PATCH). Uçtan uca test edildi: admin'den
  etkinlik oluştur → davet slug'ı ile FREE kart → katılımcı rehber sayfasında
  listelendi. Build + audit yeşil.
- Operatör artık script/SQL'e mecbur değil; `docs/STATUS.md` 2. turdaki
  "operatör notu" adım 1 bu sayfayla değişti.

### Aynı oturum, 5. tur — 60 saniyelik hızlı oluşturma + rehber araması

- ✅ **`/:locale/card/new` hızlı oluşturma sayfası**: 5 alan (ad*, unvan, şirket,
  telefon*, e-posta*) + isteğe bağlı fotoğraf (downscale + /api/uploads) → tek
  butonla anında yayın. Temiz varsayılan şablon (id 4); tasarım sonradan
  editörden değiştirilir. `?event=` banner + rehber opt-in'i destekler; detaylı
  forma link verir. Fuar davet linkinin yeni hedefi bu sayfa.
- ✅ Rehber sayfasına **arama** (isim/şirket/unvan, 5+ katılımcıda görünür,
  locale-aware lowercase) + "sonuç yok" durumu.
- ✅ Admin events davet linki ve rehber CTA'sı artık `/card/new`'e işaret ediyor.
- ✅ "Claim" akışı kontrol edildi — **zaten mevcutmuş** (`/api/account/cards/[id]/claim`
  + dashboard claimable banner'ı); önceki "eksikler" listemdeki bu madde geçersiz.
- ✅ Uçtan uca test (lokal Postgres): minimal POST → kart yayında → rehberde
  listelendi. Build + audit yeşil.

**Operatör notu — fuar hazırlığı (güncel)**
1. Etkinliği oluştur: `opsolid.de/admin/events?token=ADMIN_TOKEN` → form → slug otomatik.
2. Davet linki (sayfadan kopyala): `https://opsolid.de/tr/card/new?event=<slug>`
3. Rehber linki: `https://opsolid.de/tr/events/<slug>`

---

## 2026-04-23 üçüncü oturum — new-machine pull + smoke test

Yeni makineye geçiş sürecinin son adımı + canlı sistem doğrulama:

**Tamamlanan**
- ✅ `drpiha/opsolid-website` taze clone (mayai-website klasörü sync edildi), secrets `$HOME`'a yerleşti (SSH key için CRLF → LF fix gerekli oldu — install.sh'in Windows'ta ürettiği dosyalar CRLF'di, `sed -i 's/\r$//'` ile düzeltildi).
- ✅ `M2M_ADMIN_TOKEN` `.opsolid-deploy-secrets`'a eklendi (bundle'da yoktu, VPS ile aynı değer olduğu doğrulandı).
- ✅ Remote `bundle-one-time` branch'i silindi (`git push origin --delete`). Local'de zaten yoktu.
- ✅ SSH → VPS → `docker ps` geçer: `opsolid-app (Up 1h)`, `opsolid-db (healthy 7h)`, `kutasia-app (Up 1h)`, `kutasia-db (healthy 5d)`.
- ✅ `GET /api/health` → `{"ok":true,"dbOk":true}`.
- ✅ `GET /c/claude-test-eokd` → 200 (test kartı hâlâ yayında).
- ✅ `GET /api/m2m/orders` Bearer ile 200 + order listesi; Bearer'sız `{"error":"Unauthorized","reason":"no_header"}`.
- ✅ `GET /api/m2m/stats?range=all` Bearer ile `{total:1, published:1, revenue €39 subscription}` döner.
- ✅ `https://kutasia.com/admin/opsolid-orders` → 307 `/login` (SUPER_ADMIN guard çalışıyor); `/api/admin/opsolid-orders` → 401 (proxy çalışıyor).
- ✅ SMTP env tümü set (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `CONTACT_FROM_EMAIL`, `CONTACT_TO_EMAIL`). Son 24h log'da email/SMTP hatası yok.
- ✅ `docker-compose.yml`'a `opsolid-app` için healthcheck eklendi (`wget /api/health` → `"ok":true`, 30s interval, 20s start_period). **Deploy bekliyor** — operator `docker compose up -d --build opsolid` ile aktive eder.

**Bulgu — Kutasia VPS drift (operator aksiyonu)**
- `/opt/kutasia` HEAD = `d8c0d49` (2026-04-20). GitHub `origin/master` = `8961d9e` (Track A commit'i, 2026-04-23). **VPS stale.**
- Admin integration dosyaları (`src/app/(admin)/admin/opsolid-orders/`, `src/app/api/admin/opsolid-orders/`, `src/lib/opsolid/client.ts`) VPS'te **untracked** — önceki oturum bunları VPS'e el ile yerleştirmiş + `docker compose up -d --build kutasia` ile canlıya almış. Sayfa çalışıyor ama git divergent.
- Ayrıca `admin-shell.tsx` + `env-check.ts` uncommitted modify; `docker-compose.yml` untracked (yeni: `/var/www/kutasia/uploads:/app/public/uploads` volume mount).
- VPS'te git HTTPS auth yok (`fatal: could not read Username for 'https://github.com'`). Operator PAT remote URL kurmalı veya `git@github.com:drpiha/guestsignal.git` için deploy key eklemeli.
- Önerilen düzeltme: operator DEV makinesinden `git clone https://github.com/drpiha/guestsignal.git` → VPS'in uncommitted dosyalarını `scp` ile getir → master ile diff'le → tek bir fix branch'e (örn. `hotfix/uploads-volume + env-check`) çıkar → push. Sonra VPS'te (değişiklikleri stash ya da temiz shadow working tree ile) `git pull origin master` → `docker compose up -d --build kutasia`. Karışık pull yerine temiz checkout tercih edilmeli.

**Operatör onayı bekleyen (bu oturum dokunmadı)**
- LIVE Stripe cutover (madde #4 — `scripts/setup-stripe.ts --live` + `.env` güncelle + restart; detay `deploy/hostinger/CUTOVER.md`).
- Sentry DSN aç (madde #3 — opsiyonel, boşken SDK no-op, üretim crash olmaz).
- `test-customer-email.ts` manuel smoke — VPS'te container içinde kod exec kısıtlı (policy); operator DEV makinesinden `SMTP_*` env'ini set edip `npx tsx scripts/test-customer-email.ts <address>` çalıştırabilir.
- Gerçek test siparişi (madde #6 — browser'dan `/tr/products/digital-card` → şablon seç → Stripe `4242…` → thanks → Kutasia admin'de "Publish" → e-posta kontrol).
- Kutasia VPS drift reconcile (yukarıdaki bulgu).

**Secrets rotation tavsiyesi**
Eski makineden yeni makineye geçiş için secret'lar `bundle-one-time` branch'inde GitHub'a 1 kez commit'lendi. Repo private olsa da:
- SSH key: VPS'te `/root/.ssh/authorized_keys` güncel kalabilir, ama fırsat buldukça yeni bir key oluşturup eskisini remove et.
- `STRIPE_WEBHOOK_SECRET` + `ADMIN_TOKEN` + `M2M_ADMIN_TOKEN` — dashboard'dan yenileme + `.env` update + container restart ile düşük maliyet. Yüksek aciliyet değil (private repo + branch silindi), ama best-practice olarak önümüzdeki haftada sıradan.

---

## Tek bakışta

| Ürün | Durum | Notlar |
|---|---|---|
| Marka sitesi (hero, use cases, solutions, blog) | ✅ Canlı (Next.js 14 SSG) | — |
| Kutasia ürün sayfası | ✅ Marketing + link | Tıklama Kutasia.com'a |
| **Dijital Kartvizit — self-serve sipariş akışı** | ✅ Kod uçtan-uca tamam, LIVE cutover bekliyor | Stripe TEST modundan LIVE'a geçilmesi operator aksiyonu |
| Diğer ürünler (voice, chatbot, booking…) | ✅ Marketing sayfaları | Self-serve akış ileride |

---

## 2026-04-23 ikinci oturum — 5 track paralel ajanla tamamlandı

Önceki oturum lead-form'dan Stripe checkout'a kadar götürmüştü (canlı, TEST modu).
Bu oturum handoff'taki 5 track'i paralel agent takımıyla bitirdi:

### Track C — "El yapımı tasarım" review aşaması ✅
- Yeni `AWAITING_DESIGN` status'u; webhook artık **auto-publish etmiyor**.
- Akış: `PENDING_PAYMENT → PAID → AWAITING_DESIGN → (admin "Publish" basar) → PUBLISHED`.
- `CardOrder.designNotes`, `editToken`, `paidAt`, `awaitingDesignAt`, `publishedAt` alanları eklendi.
- `POST /api/admin/orders/[id]/publish` endpoint'i (ADMIN_TOKEN gate) — slug generation buraya taşındı.
- `/admin/orders` yeni "Tasarımda" (In design) tab'ı aldı; detay sayfasında "Yayınla" aksiyonu.
- Thanks page artık 3 durumlu: ödeme onaylı / tasarımda / yayında (QR + URL sadece yayındayken).
- Notifications: `[TASARIM]` ve `[YAYIN]` subject prefix'leri.
- Commit `ee8e445`.

### Track A — Kutasia admin birleşimi ✅
- opsolid-website'e M2M read API'ları: `GET /api/m2m/orders`, `/api/m2m/orders/[id]`,
  `POST /api/m2m/orders/[id]/actions`. Constant-time `Bearer ${M2M_ADMIN_TOKEN}` doğrulaması.
- `src/lib/order-actions.ts` — mark-contacted / cancel / publish transition logic'i tek yerde;
  hem `/api/admin/*` (ADMIN_TOKEN, URL-gated) hem `/api/m2m/*` (bearer header) bunu kullanıyor.
- Kutasia tarafında (`guestsignal` repo'su) yeni `/admin/opsolid-orders` sayfası:
  - Sidebar nav entry "OpSolid Siparişleri" (IdCard icon)
  - 4 tab: Aranacaklar / Tasarımda / Yayında / Bekleyen + count badge'leri
  - Detail page: customer + card-content + subscription + history paneli,
    aksiyon butonları (mark-contacted, publish, cancel)
  - SUPER_ADMIN rol gate'i (Kutasia'nın mevcut pattern'i)
  - Env eksikse "OpSolid API yapılandırılmamış" friendly empty state
- Env var: `M2M_ADMIN_TOKEN` (opsolid) + `OPSOLID_ADMIN_API_URL/TOKEN` (Kutasia).
- `/admin/orders?token=...` opsolid.de'de canlı — Kutasia down ise fallback.
- Commit'ler: opsolid `2bd1642`, Kutasia `8961d9e`.

### Track B — Email pipeline (operator + customer) ✅
- Admin bildirimleri zaten vardı (Telegram + CallMeBot + SMTP). Yeni: müşteri emailleri.
- `src/lib/email/{send,shell}.ts` + 3 template (confirmation / revision-ready / cancellation) × 3 locale (en/de/tr).
- Shared email-client-safe shell: inline CSS, max-width 600px, editorial palette, footer + "unsubscribe reply STOP".
- Webhook (AWAITING_DESIGN transition) → confirmation email (48h SLA + edit link + reply-to operator).
- Publish endpoint → revision-ready email (public URL + inline QR PNG + edit link + cancel link).
- Subscription canceled branch → cancellation email.
- SMTP env'leri yoksa tüm pipeline no-op (crash etmez).
- `scripts/test-customer-email.ts` smoke-test — SMTP yoksa HTML'i stdout'a döker.
- `CONTACT_FROM_EMAIL` env'i eklendi (opsiyonel; yoksa SMTP_USER).
- Commit `2bd1642` (A ile birlikte).

### Track D — Müşteri self-service edit + OG + iptal ✅
- `editToken` her siparişte oluşturuluyor (Track C wired, Track D consumes).
- `/card/edit/[orderId]?t={token}` — müşteri: `cardData`, renkler, foto/logo düzenleyebiliyor. Contact bilgisi read-only (destek konusu).
- `requireEditToken()` helper — `crypto.timingSafeEqual`, bad/missing/null-token → 403, order yok → 404, durum yanlış → 409.
- `PATCH /api/card/edit/[orderId]?t=...` — Zod-validated, sadece izinli alanlar, `OrderStatusHistory` audit satırı (`actor: customer-self-edit`). `AWAITING_DESIGN`'da düzenleme → `designNotes`'a "customer edited" hint ekler.
- `POST /api/card/cancel/[orderId]?t=...` — Stripe `subscriptions.update(cancel_at_period_end: true)`; webhook CANCELLED transition'u zaten yapıyor.
- OG image: `/c/[slug].png` — `next/og ImageResponse`, 1200×630, brand renklerinde, QR dahil. PUBLISHED olmayan order → 404 (pre-publish veri sızdırmıyor).
- `<meta property="og:image">` + Twitter card = summary_large_image eklendi `/c/[slug]`'a.
- 3 locale yeni key'ler: `content.digitalCard.edit.*` + `content.digitalCard.cancel.*`.
- `scripts/backfill-edit-tokens.ts` — eski `editToken=NULL` satırlarını doldurur (idempotent).
- Commit `e51201f`.

### Track E — LIVE mode + observability ✅
- **Sentry** (`@sentry/nextjs` 8.47.0): `sentry.{client,server,edge}.config.ts` + `instrumentation.ts` + `withSentryConfig(...)` wrapped in `next.config.mjs`. DSN yoksa SDK no-op. Error captures tagged `area: stripe-webhook | customer-email | admin-notification | admin-action | m2m-action` — sessiz failure'lar artık sessiz değil.
- **Stats:** `GET /api/m2m/stats?range=7d|30d|all` (bearer gate) + `/admin/stats?token=...` (fallback view). Ortak `src/lib/stats.ts`. Payload: revenue (one-time + subscription), orders by status, conversion rate, ortalama paid→published cycle time, son 10 aktivite.
- **Backup:** `deploy/hostinger/backup.sh` — host cron'u çalıştırır, `docker exec opsolid-db pg_dump | gzip > /var/backups/opsolid/...`, 14 günden eski dump'ları siler, log'u `/var/log/opsolid-backup.log`. Cron entry: `deploy/hostinger/crontab.example` (günlük 03:00 UTC).
- **LIVE cutover:** `scripts/setup-stripe.ts --live <sk_live> --write` — 5 şablonun LIVE product + 3 fiyatını + webhook endpoint'ini oluşturur; `.env.live` block'unu stdout'a yazar. Step-by-step: `deploy/hostinger/CUTOVER.md`.
- **Dockerfile fix:** `effect` MODULE_NOT_FOUND crashı çözüldü — Prisma CLI artık runtime image'da yok. CMD: `node server.js`. DB bootstrap host tarafından `deploy/hostinger/db-bootstrap.sh` ile yapılıyor (`psql -v ON_ERROR_STOP=1` ile `init.sql` + `patch_001_design_review.sql` + `seed.sql`). Idempotent.
- **Health:** `GET /api/health` → `{ ok, commit, dbOk }` — uptime ping için.
- Commit `0eec253`.

---

## Schema değişiklikleri (2026-04-23 ikinci oturum)

`prisma/schema.prisma` + `prisma/init.sql` güncellendi. Mevcut canlı DB için
idempotent patch: **`prisma/patch_001_design_review.sql`**.

Canlı DB'ye uygulama:
```bash
ssh -i /c/Users/User/.ssh/id_ed25519_opsolid root@srv2225520.hstgr.cloud \
  "docker exec -i opsolid-db psql -U opsolid -d opsolid" \
  < prisma/patch_001_design_review.sql
```

Yeni alanlar (`card_orders`):
- `design_notes TEXT` — tasarımcı notları / customer self-edit hint
- `edit_token TEXT UNIQUE` — müşteri self-edit URL token'ı
- `paid_at, awaiting_design_at, published_at TIMESTAMP(3)` — lifecycle zaman damgaları

---

## Deploy checklist — yeni tracker'lar canlıya

- [x] `prisma/patch_001_design_review.sql` VPS DB'ye uygulandı (5 yeni kolon + unique index + backfill 1 satır).
- [x] `/opt/opsolid-website/.env` — SMTP_HOST=smtp.gmail.com, SMTP_PORT=465, SMTP_USER, SMTP_PASS, CONTACT_FROM_EMAIL, CONTACT_TO_EMAIL eklendi.
- [x] `/opt/opsolid-website/.env` — `M2M_ADMIN_TOKEN` (32 byte base64url) eklendi.
- [x] Kutasia `/opt/kutasia/.env` — `OPSOLID_ADMIN_API_URL=https://opsolid.de` + aynı `OPSOLID_ADMIN_API_TOKEN` eklendi.
- [ ] `/opt/opsolid-website/.env` — `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` **(opsiyonel — boşken SDK no-op)**.
- [ ] VPS cron: `0 3 * * * /opt/opsolid-website/deploy/hostinger/backup.sh >> /var/log/opsolid-backup.log 2>&1` (operatör kurmalı).
- [x] `docker compose up -d --build opsolid` + `docker compose up -d --build kutasia` — ikisi de Ready.
- [x] Eski sipariş (order #1) için `edit_token` backfilled (`UPDATE card_orders SET edit_token = gen_random_uuid()::text WHERE edit_token IS NULL`).
- [ ] SMTP doğrulama: `npx tsx scripts/test-customer-email.ts operator@example.com` (operatör çalıştırmalı).
- [x] `curl -I https://opsolid.de/api/health` → `{"ok":true,"commit":"unknown","dbOk":true}`.
- [x] `curl -H "Authorization: Bearer <token>" https://opsolid.de/api/m2m/orders` → sipariş listesi. Bearer yoksa 401.
- [x] `https://opsolid.de/c/claude-test-eokd` → 200 (eski public card çalışıyor).
- [x] `https://kutasia.com/` → 200.
- [ ] Operatör: Kutasia admin'e giriş → `/admin/opsolid-orders` → sipariş listesi + detay + aksiyonlar doğrulanmalı.

---

## Yol haritası (sıradaki)

- [ ] Gerçek şablon tasarımları (kullanıcı — PNG + component)
- [ ] LIVE Stripe cutover (kullanıcı aksiyonu, cutover script + `CUTOVER.md` hazır)
- [ ] Sentry DSN aç (opsiyonel, no-op fallback var)
- [ ] Fiziksel kartvizit eklemesi (NFC kart + sevkiyat)
- [ ] Diğer ürünlerin self-serve akışa dönüştürülmesi (chatbot, voice, vb)
