import { ChevronDown } from "lucide-react";

export const FAQ_ITEMS = [
  { q: "Is Meethabesha an Ethiopian dating website?", a: "Yes. Meethabesha is a private online dating site for Habesha and Ethiopian singles. Every profile is verified and published with the person's consent, faces are always blurred, and everyone featured is 21 or older." },
  { q: "Can I use it in Addis Ababa and outside Ethiopia?", a: "Yes. Members use Meethabesha in Addis Ababa, across Ethiopia and in the diaspora. Memberships are priced in Ethiopian Birr, and you can also use our Telegram bot." },
  { q: "Who creates the profiles?", a: "Only our team. Every profile is created by an administrator after the person shown has given documented permission. Members cannot create or edit profiles." },
  { q: "What do VIP, VVIP and Super VVIP include?", a: "Every profile belongs to one category. VIP membership opens VIP profiles; VVIP opens VIP and VVIP profiles; Super VVIP opens all three. Each membership comes with a set number of contact unlocks shown on the plans page." },
  { q: "Will I ever see someone's face?", a: "No. To protect the privacy of everyone featured, faces are blurred in every photo, for every visitor and at every membership level. Our system blurs faces automatically before a photo is ever shown, and photos where it can't find a face are held back until our team has checked them." },
  { q: "How does unlocking a contact work?", a: "With an active membership that includes the profile's category, each new profile you unlock uses one contact unlock and reveals the phone or WhatsApp details the person agreed to share. Reopening a profile you already unlocked never costs another. Unlocked contacts stay in your history; their details are shown while your membership includes that profile." },
  { q: "What happens to unused credits?", a: "Credits belong to your current billing period. When you renew or change plan you receive that plan's full allowance; unused credits from the previous period do not carry over unless stated on the plans page." },
  { q: "How do I pay?", a: "Choose a plan and we'll show you our bank and Telebirr account details. Transfer the exact amount from your own bank or wallet app, then upload the receipt and transaction ID. Your plan activates as soon as our team confirms the payment. We never ask for your PIN or password." },
  { q: "Can I cancel?", a: "Yes. You can cancel from your subscription page at any time. Cancellation takes effect immediately and remaining credits for that period are forfeited, so most members simply let a plan run until its end date." },
  { q: "I'm featured on a profile and want it changed or removed.", a: "Use the correction & removal form. You don't need an account. We review every request and act on consent withdrawals as a priority." },
];

export function Faq() {
  return (
    <div className="space-y-3">
      {FAQ_ITEMS.map((f) => (
        <details
          key={f.q}
          className="group rounded-2xl bg-plum/60 px-5 ring-1 ring-line transition open:bg-plum open:ring-gold/30 hover:ring-ivory/15 sm:px-6"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left font-medium [&::-webkit-details-marker]:hidden">
            {f.q}
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ivory/[0.05] ring-1 ring-line transition group-open:rotate-180 group-open:bg-gold/15 group-open:ring-gold/30">
              <ChevronDown className="size-4 text-muted group-open:text-gold" />
            </span>
          </summary>
          <p className="-mt-1 pb-5 text-sm leading-relaxed text-muted">{f.a}</p>
        </details>
      ))}
    </div>
  );
}
