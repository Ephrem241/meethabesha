import type { Metadata } from "next";
import { WebAssistant } from "@/components/assistant/web-assistant";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "AI Assistant",
  description: "Chat privately with the AI assistant to find verified matches covered by your membership.",
  path: "/assistant",
});

export default function AssistantPage() {
  return <WebAssistant />;
}

