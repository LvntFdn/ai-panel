"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { STAGE_LABELS, STAGES, type Stage } from "@/lib/stages";
import { moveStageAction } from "./actions";

export type Card = {
  id: string;
  title: string;
  stage: Stage;
  amount: number | null;
  amountText: string;
  company: string | null;
  owner: string | null;
  lastActivity: string;
  followUp: boolean;
  source: "manual" | "ai";
};

const fmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

export function Board({ cards, editable }: { cards: Card[]; editable: boolean }) {
  const [optimistic, move] = useOptimistic(cards, (state, { id, stage }: { id: string; stage: Stage }) => state.map((c) => (c.id === id ? { ...c, stage } : c)));
  const [, start] = useTransition();
  const [over, setOver] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const drop = (id: string, stage: Stage) =>
    start(async () => {
      setError(null);
      move({ id, stage });
      const r = await moveStageAction(id, stage);
      if (!r.ok) setError(r.message ?? "Taşınamadı");
    });

  return (
    <div className="space-y-2">
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="grid auto-cols-[minmax(220px,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
        {STAGES.map((stage) => {
          const col = optimistic.filter((c) => c.stage === stage);
          const total = col.reduce((a, c) => a + (c.amount ?? 0), 0);
          return (
            <div
              key={stage}
              onDragOver={(e) => {
                if (!editable) return;
                e.preventDefault();
                setOver(stage);
              }}
              onDragLeave={() => setOver((s) => (s === stage ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/plain");
                if (id) drop(id, stage);
              }}
              className={cn("flex min-h-40 flex-col rounded-lg border bg-muted/30 p-2", over === stage && "ring-2 ring-ring")}
            >
              <div className="flex items-baseline justify-between px-1 pb-2">
                <span className="text-sm font-medium">{STAGE_LABELS[stage]}</span>
                <span className="text-xs text-muted-foreground">
                  {col.length}
                  {total ? ` · ₺${fmt.format(total)}` : ""}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {col.map((c) => (
                  <div
                    key={c.id}
                    draggable={editable}
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)}
                    className={cn("rounded-md border bg-background p-3 text-sm shadow-xs", editable && "cursor-grab active:cursor-grabbing")}
                  >
                    <Link href={`/firsatlar/${c.id}`} className="font-medium hover:underline">
                      {c.title}
                    </Link>
                    {c.company && <div className="text-xs text-muted-foreground">{c.company}</div>}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {c.amount != null && <span className="font-medium text-foreground">{c.amountText}</span>}
                      {c.owner && <span>{c.owner}</span>}
                      <span>· {c.lastActivity}</span>
                    </div>
                    {(c.followUp || c.source === "ai") && (
                      <div className="mt-1.5 flex gap-1">
                        {c.followUp && <Badge tone="warning">Takip et</Badge>}
                        {c.source === "ai" && <Badge>AI</Badge>}
                      </div>
                    )}
                    {editable && (
                      <select
                        aria-label="Aşama"
                        value={c.stage}
                        onChange={(e) => drop(c.id, e.target.value as Stage)}
                        className="mt-2 w-full rounded border bg-background px-1.5 py-1 text-xs md:hidden"
                      >
                        {STAGES.map((s) => (
                          <option key={s} value={s}>
                            {STAGE_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {editable && <p className="text-xs text-muted-foreground">Kartları sürükleyerek aşama değiştirin (telefonda kartın altındaki seçimle).</p>}
    </div>
  );
}
