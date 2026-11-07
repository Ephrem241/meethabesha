import { redirect } from "next/navigation";

/** 2. Authentication happens in the Mini App shell (Telegram sign-in, or password + link); then continue. */
export default function TgAuth() {
  redirect("/tg/discover");
}
