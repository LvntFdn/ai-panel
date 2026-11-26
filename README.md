# AI Operasyon Paneli

Tekstil e-ticaret firmaları için AI destekli satış ve operasyon paneli. Proje bağlamı ve kararlar: [CLAUDE.md](CLAUDE.md).

## Yapı

```
apps/web       Next.js (App Router) + Tailwind + shadcn/ui — panel
apps/worker    Node.js + BullMQ — IMAP senkron, AI işleme, migration
packages/db    Drizzle şeması + migration'lar (PostgreSQL 16)
packages/ai    Sağlayıcıdan bağımsız AI katmanı (şimdilik Anthropic)
packages/mail  IMAP bağlantı testi, klasör tespiti, kuyruk adları
infra/         Coolify kaynak kimlikleri (sır içermez)
```

## Yerel geliştirme

Gereken: Node 24+, pnpm 11, Docker (OrbStack).

```bash
cp .env.example .env          # değerleri doldur
pnpm install
pnpm services:up              # yerel Postgres (5433) + Redis (6380)
docker compose -f docker-compose.dev.yml --profile mail up -d   # test IMAP (13143), isteğe bağlı
pnpm db:migrate               # şemayı uygula
pnpm dev                      # web: http://localhost:3000, worker
```

Şema değişince: `packages/db/src/schema.ts` düzenle → `pnpm db:generate` → oluşan SQL'i gözden geçir → commit.

## Deploy (Coolify)

Her uygulama kendi Dockerfile'ıyla, build context repo kökü:

| Uygulama | Dockerfile | Port | Not |
|---|---|---|---|
| web | `apps/web/Dockerfile` | 3000 | sağlık: `/api/health` |
| worker | `apps/worker/Dockerfile` | — | başlarken migration'ları uygular |

Ortamlar: `staging` (main'e push) ve `production` (etiketli sürüm).

Ortam değişkenleri `.env.example`'da. Worker'a özel olanlar: `ANTHROPIC_API_KEY` (yoksa sadece ön filtre), `SMTP_*` (yoksa bildirim maili gitmez), `APP_URL` (maillerdeki bağlantılar), `UPTIME_KUMA_PUSH_URL`.

## Worker işleri

| Kuyruk | İş | Sıklık |
|---|---|---|
| `mail-sync` | IMAP senkronu (kutu başına) | 2 dk |
| `ai` | bekleyen mailleri ön filtre + AI'dan geçir, eşleştir, öneri üret | 1 dk + yeni mail gelince |
| `ops` | sabah özeti, yanıtsız uyarıları | 5 dk |
| `ops` | saklama süresi dolan gövdeleri sil | her gece 04:15 (TR) |

AI doğruluğu: `cd apps/worker && pnpm tsx --env-file=../../.env scripts/eval.ts eval/<set>.local.jsonl` (gerçek set repoya girmez).
