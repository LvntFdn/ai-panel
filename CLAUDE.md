# AI Operasyon Paneli — Proje Devir Notu

Bu dosya, claude.ai'deki planlama sohbetinden Claude Code'a devir için hazırlandı (11 Kasım 2026).
Tam plan dokümanı: https://claude.ai/artifact/TiK71WJJnBa6tarXDrd5PF (iki sekme: "Uygulama Planı" ve "Uygulama Tasarımı").

## Proje

Tekstil e-ticaret firmaları (Shopify + Trendyol/Amazon/Hepsiburada, entegratör: Entegra) için AI destekli satış ve operasyon paneli.
Mevcut cPanel posta kutularındaki mailleri IMAP ile okur, AI ile sınıflandırır, müşteri/görev/fırsat kayıtlarına dönüştürür; her aksiyon insan onaylıdır.
Hedef: önce TEK firmayla ~9 haftada canlı pilot, sonra ücretli abonelik, sonra ikinci firma.

Vaat: "Hiçbir müşteri talebi kaçmaz, her teklif takip edilir, yönetici her sabah neye müdahale etmesi gerektiğini bilir."

## Alınmış kararlar

- **Barındırma:** Kullanıcının VPS'indeki Coolify. Coolify API token'ı verilecek; altyapıyı Claude kuracak. Token `.env` içinde `COOLIFY_API_URL` ve `COOLIFY_API_TOKEN` olarak tutulur, repoya girmez.
- **Mail erişimi:** Sadece IMAP (kullanıcının açık tercihi; tüm sağlayıcılarla çalışır). Salt okuma (`EXAMINE`). cPanel/Yandex: şifre; Gmail: uygulama şifresi/OAuth2; Microsoft 365: sadece OAuth2 (XOAUTH2). MVP şifreyle, OAuth2 ikinci firmadan önce.
- **EspoCRM yok, n8n yok (şimdilik):** CRM kendi panelimizde. Sebep: tek panel, tek DB, AGPL derdi yok, versiyonlu ve test edilebilir kod. (Kullanıcıya teyit için soruldu, cevap bekleniyor; geliştirme bu varsayımla ilerliyor.)
- **"Ajan" değil, pipeline:** MVP akışı deterministik (al → filtrele → LLM yapılandırılmış JSON → eşleştir → onay kuyruğu). Araç kullanan ajan sadece ileride "verilerine soru sor" modülünde.
- **Kendi mail sunucusu:** Çok sonra, ayrı proje, uygulama VPS'inden ayrı sunucu (Stalwart/Mailcow). Panel IMAP'e dayandığı için etkilenmez.

## Teknoloji

| Katman | Seçim |
|---|---|
| Panel | Next.js (App Router) + Tailwind + shadcn/ui → Coolify `web` uygulaması |
| Worker | Node.js + BullMQ → aynı repodan `worker` uygulaması |
| DB | PostgreSQL 16 + Drizzle ORM (Coolify DB kaynağı) |
| Kuyruk | Redis (Coolify DB kaynağı) |
| Auth | Better Auth (e-posta+şifre, roller; sonra 2FA) |
| Mail | imapflow + mailparser |
| AI | Anthropic API: Haiku sınıflandırma, Sonnet özet; sağlayıcı değiştirilebilir ince katman (`packages/ai`) |
| Bildirim | cPanel SMTP ile günlük özet maili |
| Yedek | Coolify zamanlı Postgres yedeği → S3 uyumlu (R2 / B2), 14 gün |
| İzleme | Uptime Kuma + Coolify logları |

Monorepo (pnpm): `apps/web`, `apps/worker`, `packages/db`, `packages/ai`.
Ortamlar: Coolify'da `staging` (main push) ve `production` (etiketli sürüm). Her uygulama kendi Dockerfile'ı.
Adresler: `app.<alanadi>` müşteri paneli, `admin.<alanadi>` yönetim paneli (aynı uygulama, ayrı yetki).

## Veri modeli (MVP, 13 tablo, hepsinde `tenant_id`)

tenants, users (rol), mailboxes (IMAP host, kullanıcı, AES-256-GCM şifreli parola, last_uid, uidvalidity, durum), mailbox_access, threads (son mesaj, yanıt bekliyor mu), messages (Message-ID, from/to, konu, metin, ek meta — dosya değil), ai_results (sınıf, öncelik, özet, çıkarılan alanlar, confidence, model, token, maliyet), companies, contacts, tasks, opportunities (aşama, tutar), review_items (onay kuyruğu), audit_log.
Benzersiz anahtar: (mailbox_id, message_id). Sipariş/stok tabloları faz 2.

## Fazlar

- **Faz 0 (H1) Hazırlık:** firma süreç görüşmesi; yazılı pilot onayı + veri işleme sözleşmesi; 2–3 test kutusu; 150–200 anonim örnek mail (etiketli değerlendirme seti); VPS envanteri; alan adı, API anahtarı, GitHub repo.
- **Faz 1 (H1–2) Altyapı:** Coolify proje/ortamlar, Postgres+Redis, yedek + geri yükleme testi, monorepo, Drizzle şema/migration, giriş+roller+tenant bağlamı, Dockerfile, otomatik deploy, SSL, Uptime Kuma. Çıktı: giriş yapılabilen boş panel staging'de.
- **Faz 2 (H2–3) Mail alma:** panelden kutu ekleme + bağlantı testi; worker 2–3 dk'da bir senkron (UID/UIDVALIDITY); ilk yüklemede son 30 gün, INBOX + Gönderilmişler; zincirleme (Message-ID/In-Reply-To/References, yoksa konu+katılımcı); çift kayıt engeli; hata/yeniden deneme/son senkron göstergesi.
- **Faz 3 (H3–4) AI:** sınıf listesi + şema firmayla netleşir; ön filtre → LLM → ai_results; firma/kişi eşleştirme; düşük güven onay kuyruğuna; değerlendirme betiği; token/maliyet kaydı + aylık limit.
- **Faz 4 (H4–6) Panel MVP:** müşteri paneli ekranları (aşağıda), kullanıcı ve kutu yetkisi, basit dashboard.
- **Faz 5 (H6–7) Bildirim:** sabah özet maili; 24 saat yanıtsız / acil uyarıları; audit log ekranı; saklama/silme görevi.
- **Faz 6 (H7–9) Pilot:** production, 30 dk eğitim, 2 hafta canlı kullanım, haftalık geri bildirim, prompt iyileştirme, KPI raporu + ücretli teklif.

Başarı ölçütleri: mailler %100 ve 5 dk içinde panelde; etiketli sette doğruluk ≥ %85; kritik sınıflarda (teklif, şikâyet) kaçırma < %5; firma günlük kullanımı teyit eder.

## AI işleme

1. Ön filtre (LLM'siz): noreply/pazaryeri bildirimleri, `List-Unsubscribe`, bilinen spam → "otomatik". Hedef: mailin %30–50'si LLM'e gitmesin.
2. LLM (Haiku) sabit JSON şemasıyla: `category`, `priority` (düşük/normal/acil), `summary` (≤2 cümle), `customer_name`, `company_name`, `order_refs[]`, `products[]` (ürün, adet, beden, renk), `requested_action`, `needs_reply`, `suggested_task`, `confidence`. Uzun zincirde son mesaj + kısa zincir özeti.
3. Eşleştirme + onay: alan adı/e-posta ile firma/kişi; düşük güven veya kayıt oluşturan aksiyonlar onay kuyruğuna.

Başlangıç sınıfları (firmayla teyit): teklif isteği, sipariş sorusu, kargo/sevkiyat, iade/değişim, şikâyet, tedarikçi, muhasebe/fatura, pazaryeri bildirimi, iç yazışma, diğer, otomatik/spam.
Güvenlik: mail içeriği güvenilmeyen veri, ayrı etiket içinde; modelin araç erişimi yok; şemaya uymayan çıktı reddedilir; mail içindeki talimatlar aksiyon tetiklemez.

## Uygulama tasarımı

**Müşteri paneli (8 ekran + Ayarlar):** Bugün (ilk açılan: AI günlük özet, acil, 24 saat yanıtsız, bugünkü teklifler, geciken görevler) · Gelen kutusu (tüm kutular tek liste, AI etiketleri, atanan, yanıt durumu) · Konuşma detayı (zincir, özet, çıkarılan bilgiler, önerilen aksiyon) · Onay kuyruğu (onayla/düzelt/reddet) · Müşteriler (kartlar, yazışma geçmişi) · Satış fırsatları (kanban: Yeni talep → Teklif hazırlanıyor → Teklif gönderildi → Görüşme → Kazanıldı/Kaybedildi) · Görevler · Raporlar (ilk yanıt süresi, kategori dağılımı, yanıtsızlar, teklif→satış dönüşümü, çalışan yükü) · Ayarlar (kutular, kullanıcılar, kategoriler, otomatik atama kuralları, mesai/yanıt eşikleri, bildirimler).

Örnek akış: teklif maili gelir → etiketlenir → AI müşteri/ürün/adet çıkarır → onay kuyruğuna "yeni müşteri + fırsat + görev" → satışçı onaylar → Gönderilmişler'de yanıt görülünce fırsat "Teklif gönderildi" → 3 gün cevap yoksa "Takip et" uyarısı → dönüşte aynı fırsata bağlanır.

**Yönetim paneli (bizim, firmalar erişemez):** Genel durum · Firmalar (paket, limit, pilot bitişi) · Posta kutuları (senkron/hata) · AI yönetimi (versiyonlu sınıf ve prompt şablonları, firma bazında özelleştirme, model) · Kalite (düzeltilen/reddedilen öneriler) · Kullanım ve maliyet · Abonelik (MVP elle) · Destek (kayıtlı "firma olarak görüntüle") · Sistem. MVP'de sadece: Firmalar, Posta kutuları, Kullanım ve maliyet, Sistem.

**Roller:** Firma yöneticisi (her şey) · Satış (gelen kutusu, onay, müşteri, fırsat, görev) · Müşteri hizmetleri (fırsatları sadece görür) · Görüntüleyici (rapor + Bugün, salt okuma) · Süper admin (biz). Mail görünürlüğü her zaman kutu erişimiyle sınırlı.

**Paketler (fiyatlar doğrulanmamış hipotez):** AI Mail · AI Sales (ilk satış) · AI Operations.

## Güvenlik / KVKK

Firma veri sorumlusu, biz veri işleyen → veri işleme sözleşmesi; çalışanlara yazılı bilgilendirme; yurt dışı aktarım dayanağı (AI sağlayıcısı); mesaj gövdeleri varsayılan 12 ay saklama; kişisel kutular kapsam dışı. Avukat kontrolü önerildi.
IMAP parolaları AES-256-GCM, anahtar sadece Coolify env'de; her sorgu tenant + kutu yetkisiyle süzülür; HTTPS; giriş deneme sınırı; audit log.
Sunucu: SSH anahtarla, root girişi kapalı, sadece 22/80/443; Postgres/Redis dışa kapalı; unattended-upgrades.

## Pilot sonrası sıra

İkinci firma (OAuth2, firma bazında sınıf listesi) → AI yanıt taslağı (gönderim onaylı) → sipariş/stok (önce Shopify Admin API; Entegra API'si teyit edilirse Entegra; yoksa pazaryeri API'leri) → "verilerine soru sor" ajanı → müşteri geri kazanım kampanyaları → kendi mail sunucusu.

## Açık konular / kullanıcıdan beklenenler

- [ ] EspoCRM'siz kendi CRM kararının teyidi
- [x] Coolify API URL + token (.env; tüm kaynaklar, read/write/deploy, read:sensitive yok)
- [x] VPS: Xeon Gold 5218, 32 GB, Coolify 4.7.5; üzerinde yaz-tahtaya, nextcloud, n8n (durmuş) var — dokunma
- [x] Alan adı: akilliofis.tr — test. (staging, bağlı), test-admin., app., admin. (A → 185.81.155.41)
- [x] GitHub: LvntFdn/ai-panel (private), Coolify GitHub App "sapling-agent-ai"
- [ ] Boş disk alanı (bilinmiyor)
- [ ] Anthropic API anahtarı (kod hazır; worker env `ANTHROPIC_API_KEY`)
- [ ] Bildirimler için SMTP gönderici kutu (kod hazır; worker env `SMTP_*`)
- [ ] Test için 1 gerçek IMAP kutusu (panelden eklenecek; parola sohbete yazılmaz)
- [x] Yedek: Cloudflare R2 `ai-panel-backups`, günlük, 14 gün; geri yükleme test edildi

## Çalışma kuralları

- Kullanıcıyla Türkçe konuş.
- Uzun süren bir iş bittiğinde veya kullanıcının kararı/onayı gerektiğinde bildirim gönder (kullanıcı bunu açıkça istedi).
- Sırları (token, parola, API anahtarı) asla repoya yazma; `.env` + `.gitignore`.
- Kaynak kimlikleri ve altyapı notları: `infra/coolify.md`. Staging sırları: `.env.staging` (git dışı).
- Kullanıcı ekleme (kayıt kapalı): worker konteynerinde `node dist/create-user.js --email … --name … --role … [--tenant slug --tenant-name …]`.
- Parola sıfırlama: worker konteynerinde `node dist/reset-password.js --email …` (yeni parola bir kez gösterilir, oturumlar kapanır).

## Durum (13 Kasım 2026)

**Faz 1 tamam:** monorepo, Drizzle şema + migration, staging (web + worker + Postgres + Redis) https://test.akilliofis.tr, otomatik deploy, SSL, Better Auth girişi + roller + tenant bağlamı, günlük R2 yedeği (geri yükleme test edildi).
Uptime Kuma: `ops` ortamında kurulu, https://durum.akilliofis.tr bağlı ama **bilerek başlatılmadı** (ilk açan yönetici hesabını alır). Kullanıcı başlatıp hesabı oluşturunca: HTTP monitörü `https://test.akilliofis.tr/api/health` (anahtar kelime `"ok":true`), Push monitörü → URL'yi worker env'ine `UPTIME_KUMA_PUSH_URL` olarak ekle, bildirim kanalı (Telegram önerildi).

**Faz 2 tamam:** panelden kutu ekleme + bağlantı testi + Gönderilmişler seçimi, kutu erişimi, worker senkronu (2 dk, EXAMINE, UID/UIDVALIDITY, son 30 gün, INBOX + Sent), zincirleme, çift kayıt engeli, hata/yeniden deneme (şifre hatasında otomatik deneme yok), gelen kutusu listesi + konuşma detayı, yönetimde kutu durumu. Yerelde GreenMail ile uçtan uca test edildi. **Gerçek bir IMAP kutusuyla henüz denenmedi** (kullanıcıdan test kutusu bekleniyor).

Faz 2 kararları:
- Gönderilen/gelen ayrımı: Gönderilmişler klasörü veya gönderen = kutu adresi → `outbound`.
- Otomatik mailler (List-Unsubscribe, Auto-Submitted, Precedence: bulk, noreply) "yanıt bekliyor" sayılmaz.
- 20 MB üstü maillerin gövdesi indirilmez (zarf bilgisi saklanır); gövde 100 bin karakterde kesilir; ekler sadece meta.
- Firma yöneticisi tüm kutuları görür; diğer roller sadece `mailbox_access` ile açılan kutuları.

## Durum (26 Kasım 2026) — Faz 3, 4, 5 kodu tamam; dış gereksinimler bekleniyor

**Faz 3 (AI) tamam, gerçek modelle denenmedi:** `packages/ai` (kategoriler, ön filtre, şema denetimi, öneri mantığı, Haiku sınıflandırma, Sonnet günlük özet, sahte sağlayıcı), worker AI kuyruğu (`ai`, 1 dk + yeni mail gelince), eşleştirme (kişi e-postası → alan adı → firma; kayıt OLUŞTURMAZ), onay kuyruğu (zincir başına tek bekleyen öneri), aylık bütçe (`tenants.monthly_ai_budget_usd`, dolunca `deferred`), değerlendirme betiği `apps/worker/scripts/eval.ts` (gerçek set `*.local.jsonl`, repoya girmez).
**Faz 4 (panel) tamam:** Bugün, gelen kutusu (kategori/öncelik/atanan/arama filtreleri), konuşma detayı (AI paneli, kategori düzeltme, atama, kapat, görev/fırsat oluştur), onay kuyruğu (düzelt/onayla/reddet, geçmiş), müşteriler (firma/kişi kartları), fırsat kanbanı (sürükle-bırak), görevler, raporlar, ayarlar (kullanıcılar, eşikler, bildirimler, kategoriler, atama kuralları, AI kullanımı, işlem kayıtları), hesabım. Yönetim: genel durum, firmalar (oluştur + ilk yönetici, düzenle, kalıcı sil), kutular, kullanım ve maliyet, sistem.
**Faz 5 (bildirim) tamam, SMTP'siz:** sabah özeti (iş günü, firma saatinde; yöneticilere tam, satış/MH'ye kişisel), acil uyarı (taze mail), yanıtsız uyarısı (mesai içinde, kişi başına toplu), `notification_log` ile tekrar engeli, saklama görevi (gece, gövde + AI özeti silinir), audit log ekranı.

Faz 3–5 kararları:
- AI anahtarı yoksa: ön filtre çalışır, kalan mailler `deferred` olur; anahtar eklenince kendiliğinden işlenir. `AI_PROVIDER=mock` sadece yerel.
- İlk yüklemede 14 günden eski mailler öneri üretmez, 6 saatten eski mailler acil uyarısı göndermez (sel önleme).
- Fırsat aşaması otomatik: zincire bağlı fırsat Yeni/Hazırlanıyor iken Gönderilmişler'de yanıt → "Teklif gönderildi"; müşteri yanıt verirse → "Görüşme". Takip: "Teklif gönderildi" + son yazışma bizden + N gün (vars. 3).
- Bildirimler kutu erişimine göre süzülür; günlük AI özet metni sadece firma yöneticilerine.
- Sonnet özet isteğinde sunucu tarafı yedek model (`fallbacks: "default"`) açık.
- Alt sorguda Drizzle sütunu (`${users.id}`) nitelendirilmemiş `"id"` olarak yazılıyor → alt sorgularda `"users"."id"` gibi açık yaz.

**Kullanıcıdan beklenenler (bunlar gelince pilot başlar):**
1. Anthropic API anahtarı → Coolify'da worker env `ANTHROPIC_API_KEY`, sonra worker'ı yeniden başlat. İlk iş: `scripts/eval.ts` ile firmanın etiketli setinde doğruluk ölç (hedef ≥ %85).
2. Bildirim için SMTP (cPanel'de bir gönderici kutu) → worker env `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. (`APP_URL` staging'de tanımlı.)
3. Gerçek IMAP test kutusu → panelden eklenecek.
4. Firmayla sınıf listesi teyidi (Ayarlar → Kategoriler'den ad/kapama yapılabilir; yeni sınıf kod değişikliği ister).
5. Uptime Kuma'yı başlatıp hesap oluşturma (yukarıdaki not).
6. Faz 6: production ortamı (app./admin. alan adları, etiketli sürüm) — pilot firma onayından sonra.

## Yerel geliştirme notları
- Portlar: Postgres 5433, Redis 6380 (5432/6379 başka projede ve OrbStack yönlendirmesi takılıyor), test IMAP 13143, test SMTP 13025.
- Test IMAP: `docker compose -f docker-compose.dev.yml --profile mail up -d`, mailler: `cd apps/worker && pnpm tsx scripts/dev-imap-seed.ts initial|new|dup|live|ai`, tek senkron: `pnpm tsx --env-file=../../.env scripts/dev-sync-once.ts`.
- AI'yı ağsız denemek: `AI_PROVIDER=mock pnpm tsx --env-file=../../.env scripts/dev-ai-once.ts [--digest] [--alerts]` (SMTP için `SMTP_HOST=127.0.0.1 SMTP_PORT=13025 SMTP_SECURE=false`).
- Web dev: `next dev` `--env-file` ile açılmaz (alt süreçlere aktarılamıyor); `.env`'yi kabukta yükleyip `apps/web`'de `next dev` çalıştır. Coolify token'ında `|` olduğu için `.env`'yi `source` etmek o satırda hata verir (zararsız).
- Testler: `pnpm --filter @ai-panel/worker test`.
