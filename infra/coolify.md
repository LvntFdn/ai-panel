# Coolify kaynakları (sır içermez)

Parolalar ve staging anahtarları yerelde `.env.staging` dosyasında (git dışı) ve Coolify'da.

- Sunucu: `zgjphd7rrjhbuo3zqjwacigd` (Xeon Gold 5218, 32 GB, Coolify 4.7.5)
- GitHub kaynağı: `nhtj0oj9uki5ivrez9cnbbgi` (GitHub App "sapling-agent-ai"), repo `LvntFdn/ai-panel`
- Proje "Claude": `7thwjlsojfbbaz0w8qwipn45`
  - production ortamı: `uwzjqvltsahcj7gkh0fvcmfc`
  - staging ortamı: `rkdt0hotmxvnmz06e2n0rwxl`

## ops ortamı (`z1tfovi6odnitcbfo7o90uzy`)
| Kaynak | Ad | UUID | Not |
|---|---|---|---|
| Servis | uptime-kuma | `wfcurl1cdrkcu8ljzrthlnqg` | louislam/uptime-kuma:2, https://durum.akilliofis.tr, **başlatılmadı** — kullanıcı başlatıp hemen yönetici hesabı oluşturmalı |

## staging
| Kaynak | Ad | UUID | Not |
|---|---|---|---|
| PostgreSQL 16 | ai-panel-db | `o5ysbdospq30bogcs5mhh00n` | dışa kapalı, kullanıcı/db `aipanel` |
| Redis 7 | ai-panel-redis | `lmcsv34udabirgoidsaoddpt` | dışa kapalı, `noeviction`, `appendonly` |
| Uygulama | ai-panel-web | `py592hrqa13j5qxme0jhplyx` | `apps/web/Dockerfile`, port 3000, sağlık `/api/health` (host 127.0.0.1) |
| Uygulama | ai-panel-worker | `bwwrpdeb42q6pztm6szpofcx` | `apps/worker/Dockerfile`, alan adı yok, başlarken migration |
| S3 depolama | r2-ai-panel | `iyqbwpzk3kvh8pb8mfwawmz6` | Cloudflare R2 bucket `ai-panel-backups`, token sadece bu bucket'a |
| Yedek zamanlaması | ai-panel-db | `cerftiyyngumkwfdjrjkjdee` | `30 0 * * *` UTC (03:30 TR), R2'de 14 gün, sunucuda 3 gün |

## Yedekten geri yükleme (13 Kasım 2026'da test edildi: 16 tablo + kullanıcılar geldi)
Sunucu terminali (Coolify → Servers → localhost → Terminal):
```
ls -la /data/coolify/backups/databases/root-team-0/ai-panel-db-o5ysbdospq30bogcs5mhh00n/
f=$(ls -t /data/coolify/backups/databases/root-team-0/ai-panel-db-o5ysbdospq30bogcs5mhh00n/*.dmp | head -1)
docker exec -i <HEDEF_DB_UUID> pg_restore -U aipanel -d aipanel --no-owner < "$f"
```
Sunucudaki kopya 3 günden eskiyse dosyayı R2'den indirip aynı şekilde `pg_restore` ile açın.
Gerçek kurtarmada önce boş bir hedef DB'ye açıp kontrol edin; çalışan DB'nin üstüne doğrudan yazmayın.

Adres: https://test.akilliofis.tr (Let's Encrypt, Coolify yeniliyor).

## Alan adları (akilliofis.tr, hepsi A → 185.81.155.41)
| Ad | Kullanım |
|---|---|
| test | staging müşteri paneli (bağlı) |
| test-admin | staging yönetim paneli (ileride) |
| app | production müşteri paneli (pilotta) |
| admin | production yönetim paneli (pilotta) |
`main`'e push → ikisi de otomatik deploy.

Not: Ortam değişkenleri `is_buildtime=false` (sırlar imaj katmanlarına girmesin).
Not: Coolify sağlık kontrolü `localhost` ile yapılırsa Alpine'de IPv6'ya çözülüp başarısız oluyor; host `127.0.0.1` olmalı.
