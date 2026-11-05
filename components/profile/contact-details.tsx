"use client";

import { Copy, MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export type Contact = { phone: string | null; whatsapp: string | null; alternativeContact: string | null };

function waLink(n: string) {
  return `https://wa.me/${n.replace(/[^\d]/g, "")}`;
}

/** An unlocked contact: phone (copy / call), WhatsApp and any other contact the person shared. */
export function ContactDetails({ contact, name }: { contact: Contact; name: string }) {
  const copy = async (v: string) => {
    try {
      await navigator.clipboard.writeText(v);
      toast.success("Number copied");
    } catch {
      toast.error("Couldn't copy — please copy it manually.");
    }
  };
  return (
    <div className="space-y-3">
      {contact.phone && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-midnight/60 p-3.5 ring-1 ring-gold/20">
          <div className="min-w-0">
            <div className="text-xs text-muted">Phone</div>
            <a href={`tel:${contact.phone.replace(/\s/g, "")}`} className="block truncate font-medium tracking-wide">{contact.phone}</a>
          </div>
          <div className="flex gap-1.5">
            <Button size="icon" variant="secondary" onClick={() => copy(contact.phone!)} aria-label="Copy phone number"><Copy /></Button>
            <Button size="icon" variant="secondary" asChild><a href={`tel:${contact.phone.replace(/\s/g, "")}`} aria-label={`Call ${name}`}><Phone /></a></Button>
          </div>
        </div>
      )}
      {contact.whatsapp && (
        <Button asChild size="lg" className="w-full bg-none bg-[#1f9d55] shadow-none hover:bg-[#23b062] hover:brightness-100 hover:shadow-none">
          <a href={waLink(contact.whatsapp)} target="_blank" rel="noopener noreferrer"><MessageCircle /> Message on WhatsApp</a>
        </Button>
      )}
      {contact.alternativeContact && (
        <div className="rounded-2xl bg-midnight/60 p-3.5 text-sm ring-1 ring-line">
          <div className="text-xs text-muted">Other contact</div>
          <div className="mt-0.5 break-words">{contact.alternativeContact}</div>
        </div>
      )}
    </div>
  );
}
