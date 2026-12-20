import { createClient } from "@/lib/supabase/server";
import ChatView from "@/components/ChatView";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: messages } = await supabase
    .from("chat_messages")
    .select("id, role, content, created_at")
    .eq("user_id", user!.id)
    .order("created_at", { ascending: true })
    .limit(50);

  return <ChatView initialMessages={(messages ?? []) as never} />;
}
