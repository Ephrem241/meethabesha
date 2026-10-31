import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in", alternates: { canonical: "/login" } };

export default function Page() {
  return <Suspense><LoginForm /></Suspense>;
}
