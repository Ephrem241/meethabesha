import { ChevronDown } from "lucide-react";

export const FAQ_ITEMS = [
  { q: "Who creates the profiles?", a: "Only our team. Every profile is created by an administrator after the person shown has given documented permission. Members cannot create or edit profiles." },
  { q: "How does unlocking a contact work?", a: "With an active subscription, each new profile you unlock uses one contact credit and reveals the phone or WhatsApp details the person agreed to share. Reopening a profile you already unlocked never costs another credit." },
  { q: "What happens to unused credits?", a: "Credits belong to your current billing period. When you renew or change plan you receive that plan's full allowance; unused credits from the previous period do not carry over unless stated on the plans page." },
  { q: "Is my payment secure?", a: "Payments are handled by our payment provider on their secure checkout page. We never see or store your card or mobile-money credentials, and a subscription only activates after we verify the payment directly with the provider." },
  { q: "Can I cancel?", a: "Yes. You can cancel from your subscription page at any time. Cancellation takes effect immediately and remaining credits for that period are forfeited, so most members simply let a plan run until its end date." },
  { q: "I'm featured on a profile and want it changed or removed.", a: "Use the correction & removal form. You don't need an account. We review every request and act on consent withdrawals as a priority." },
];

export function Faq() {
  return (
    <div className="divide-y divide-line overflow-hidden rounded-[1.5rem] bg-plum/60 ring-1 ring-line">
      {FAQ_ITEMS.map((f) => (
        <details key={f.q} className="group px-5 sm:px-6">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left font-medium [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDown className="size-5 shrink-0 text-muted transition group-open:rotate-180" />
          </summary>
          <p className="-mt-1 pb-5 text-sm leading-relaxed text-muted">{f.a}</p>
        </details>
      ))}
    </div>
  );
}
