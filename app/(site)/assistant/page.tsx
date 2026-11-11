import type { Metadata } from "next";
import { WebAssistant } from "@/components/assistant/web-assistant";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "AI Matchmaker",
  description: "Chat privately with the AI matchmaker to find verified matches covered by your membership.",
  path: "/assistant",
});

export default function AssistantPage() {
  return <WebAssistant />;
}

