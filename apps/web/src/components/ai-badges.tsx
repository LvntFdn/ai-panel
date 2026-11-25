import { CATEGORY_TONES, isCategory, PRIORITY_LABELS } from "@ai-panel/ai/categories";
import { Badge } from "@/components/ui/badge";

export function CategoryBadge({ category, label }: { category: string | null | undefined; label: string }) {
  if (!category) return null;
  return <Badge tone={isCategory(category) ? CATEGORY_TONES[category] : "neutral"}>{label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string | null | undefined }) {
  if (priority !== "urgent") return null;
  return <Badge tone="danger">{PRIORITY_LABELS.urgent}</Badge>;
}
