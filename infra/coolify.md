# Coolify kaynakları (sır içermez)

- Sunucu: `zgjphd7rrjhbuo3zqjwacigd` (Xeon Gold 5218, 32 GB, Coolify 4.7.5)
- Proje "Claude": `7thwjlsojfbbaz0w8qwipn45`
  - production ortamı: `uwzjqvltsahcj7gkh0fvcmfc`
  - staging ortamı: `rkdt0hotmxvnmz06e2n0rwxl`

## staging
| Kaynak | Ad | UUID | İmaj |
|---|---|---|---|
| PostgreSQL | ai-panel-db | `o5smxmkgvt9rop2bxw27kmds` | postgres:16-alpine |
| Redis | ai-panel-redis | `4m5bojnrqnlxydvk2csptjvx` | redis:7-alpine |

İkisi de dışa kapalı (is_public=false), 12 Kasım 2026'da başlatıldı, durum: running:healthy.
Redis yapılandırması (redis_conf, base64 ile gönderildi): `maxmemory 512mb`, `maxmemory-policy noeviction`, `appendonly yes`.
API bu alanı geri döndürmüyor; worker ilk bağlandığında `CONFIG GET maxmemory-policy` ile doğrulanacak (BullMQ da uyarı verir).
