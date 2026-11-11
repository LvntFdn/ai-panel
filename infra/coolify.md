# Coolify kaynakları (sır içermez)

Parolalar ve staging anahtarları yerelde `.env.staging` dosyasında (git dışı) ve Coolify'da.

- Sunucu: `zgjphd7rrjhbuo3zqjwacigd` (Xeon Gold 5218, 32 GB, Coolify 4.7.5)
- GitHub kaynağı: `nhtj0oj9uki5ivrez9cnbbgi` (GitHub App "sapling-agent-ai"), repo `LvntFdn/ai-panel`
- Proje "Claude": `7thwjlsojfbbaz0w8qwipn45`
  - production ortamı: `uwzjqvltsahcj7gkh0fvcmfc`
  - staging ortamı: `rkdt0hotmxvnmz06e2n0rwxl`

## staging
| Kaynak | Ad | UUID | Not |
|---|---|---|---|
| PostgreSQL 16 | ai-panel-db | `o5ysbdospq30bogcs5mhh00n` | dışa kapalı, kullanıcı/db `aipanel` |
| Redis 7 | ai-panel-redis | `lmcsv34udabirgoidsaoddpt` | dışa kapalı, `noeviction`, `appendonly` |
| Uygulama | ai-panel-web | `py592hrqa13j5qxme0jhplyx` | `apps/web/Dockerfile`, port 3000, sağlık `/api/health` (host 127.0.0.1) |
| Uygulama | ai-panel-worker | `bwwrpdeb42q6pztm6szpofcx` | `apps/worker/Dockerfile`, alan adı yok, başlarken migration |

Geçici adres: http://py592hrqa13j5qxme0jhplyx.185.81.155.41.sslip.io (alan adı bağlanınca değişecek).
`main`'e push → ikisi de otomatik deploy.

Not: Coolify sağlık kontrolü `localhost` ile yapılırsa Alpine'de IPv6'ya çözülüp başarısız oluyor; host `127.0.0.1` olmalı.
