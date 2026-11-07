import { Globe, Send, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/misc";

const SOURCES = {
  web: { label: "Website", Icon: Globe, tone: "neutral" as const },
  telegram_bot: { label: "Telegram bot", Icon: Send, tone: "gold" as const },
  telegram_miniapp: { label: "Mini App", Icon: Smartphone, tone: "rose" as const },
};

/** Where an unlock, report or AI message happened (derived on the server). */
export function SourceBadge({ source }: { source: string | null | undefined }) {
  const s = SOURCES[(source ?? "web") as keyof typeof SOURCES] ?? SOURCES.web;
  return (
    <Badge tone={s.tone}>
      <s.Icon aria-hidden /> {s.label}
    </Badge>
  );
}
