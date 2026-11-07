import { pageMetadata } from "@/lib/seo";
import { RegisterForm } from "./register-form";

export const metadata = pageMetadata({
  title: "Create account",
  description: "Create a free account to save favorite profiles and unlock verified contacts with a membership. Adults 21+ only; your details are never shown publicly.",
  path: "/register",
});

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// `next` is read on the server (validated by safeNext in the form) so the page renders fully without JavaScript.
export default async function Page({ searchParams }: Props) {
  const next = (await searchParams).next;
  return <RegisterForm nextParam={Array.isArray(next) ? next[0] : (next ?? null)} />;
}
