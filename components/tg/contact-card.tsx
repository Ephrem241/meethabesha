"use client";

import { Copy, MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";
import { useTelegram } from "./telegram-provider";
import { TgButton } from "./ui";

export type TgContact = { phone: string | null; whatsapp: string | null; alternativeContact: string | null };

/** An unlocked contact (only ever received from the server after an unlock). */
export function TgContactCard({ contact, name }: { contact: TgContact; name: string }) {
  const { t, haptic, openLink } = useTelegram();
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      haptic("success");
      toast.success(t("tg.contact.copied"));
    } catch {
      toast.error(t("error.generic"));
    }
  };
  const tel = (n: string) => `tel:${n.replace(/\s/g, "")}`;
  return (
    <div className="space-y-2.5" data-protected>
      {contact.phone && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-tg-surface-2 p-3.5">
          <div className="min-w-0">
            <div className="text-xs text-tg-muted">{t("tg.contact.phone")}</div>
            <a href={tel(contact.phone)} className="block truncate font-medium tracking-wide">{contact.phone}</a>
          </div>
          <div className="flex gap-1.5">
            <TgButton size="icon" variant="outline" onClick={() => copy(contact.phone!)} aria-label={t("tg.contact.copy")}><Copy /></TgButton>
            <TgButton size="icon" variant="soft" asChild><a href={tel(contact.phone)} aria-label={`${t("tg.contact.call")} ${name}`}><Phone /></a></TgButton>
          </div>
        </div>
      )}
      {contact.whatsapp && (
        <TgButton size="lg" className="w-full bg-none bg-[#1f9d55] shadow-none" onClick={() => openLink(`https://wa.me/${contact.whatsapp!.replace(/[^\d]/g, "")}`)}>
          <MessageCircle /> {t("tg.contact.whatsapp")}
        </TgButton>
      )}
      {contact.alternativeContact && (
        <div className="rounded-2xl bg-tg-surface-2 p-3.5 text-sm">
          <div className="text-xs text-tg-muted">{t("tg.contact.other")}</div>
          <div className="mt-0.5 break-words">{contact.alternativeContact}</div>
        </div>
      )}
      <p className="pt-1 text-xs leading-relaxed text-tg-muted">{t("unlock.respect")}</p>
    </div>
  );
}
