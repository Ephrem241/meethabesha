import { redirect } from "next/navigation";

/** The bot's "Delete account" button opens /tg/settings. */
export default function TgSettingsAlias() {
  redirect("/tg/me");
}
