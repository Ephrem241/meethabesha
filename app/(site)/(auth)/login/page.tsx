import { pageMetadata } from "@/lib/seo";
import { LoginForm } from "./login-form";

export const metadata = pageMetadata({
  title: "Sign in",
  description: "Sign in to your account to browse verified profiles, see your saved favorites and unlock contacts with your membership.",
  path: "/login",
});

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// `next` is read on the server (validated by safeNext in the form) so the page renders fully without JavaScript.
export default async function Page({ searchParams }: Props) {
  const next = (await searchParams).next;
  return <LoginForm nextParam={Array.isArray(next) ? next[0] : (next ?? null)} />;
}
