import { Suspense } from "react";
import { RegisterForm } from "./register-form";

export const metadata = { title: "Create account", description: "Create a free account to save favorites and unlock verified contacts.", alternates: { canonical: "/register" } };

export default function Page() {
  return <Suspense><RegisterForm /></Suspense>;
}
