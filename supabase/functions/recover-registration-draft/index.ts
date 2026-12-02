import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { token } = await req.json();
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return json({ error: "Invalid or expired recovery link" }, 400);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: recovery, error } = await admin
      .from("form_draft_recovery_tokens")
      .select("id,draft_id,expires_at,revoked_at")
      .eq("token_hash", tokenHash)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (error || !recovery) return json({ error: "This recovery link is invalid or has expired. Please contact the church office." }, 404);
    const { data: draft, error: draftError } = await admin
      .from("form_drafts")
      .select("form_data,current_step,expires_at")
      .eq("id", recovery.draft_id)
      .eq("form_key", "registration")
      .maybeSingle();
    if (draftError || !draft) return json({ error: "This registration draft is no longer available." }, 404);
    return json({ formData: draft.form_data ?? {}, currentStep: draft.current_step ?? 1 });
  } catch {
    return json({ error: "Unable to recover this draft right now." }, 500);
  }
});
