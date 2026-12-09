import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const memberCode = typeof body.memberCode === "string" ? body.memberCode.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!/^RCCG-SH-\\d{4}-\\d{4}$/i.test(memberCode) || !password || password.length > 256) {
      return json({ error: "Member ID or password is incorrect." }, 401);
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: member } = await admin.from("members")
      .select("id, membership_status")
      .ilike("member_code", memberCode)
      .maybeSingle();
    if (!member || member.membership_status !== "active") {
      return json({ error: "Member ID or password is incorrect." }, 401);
    }

    const { data: profile } = await admin.from("profiles")
      .select("id")
      .eq("member_id", member.id)
      .maybeSingle();
    if (!profile?.id) return json({ error: "Member ID or password is incorrect." }, 401);

    const { data: userData, error: userError } = await admin.auth.admin.getUserById(profile.id);
    const authUser = userData?.user;
    if (userError || !authUser) return json({ error: "Member ID or password is incorrect." }, 401);

    const loginBody = authUser.phone_confirmed_at && authUser.phone
      ? { phone: authUser.phone, password }
      : authUser.email_confirmed_at && authUser.email
        ? { email: authUser.email, password }
        : authUser.phone
          ? { phone: authUser.phone, password }
          : authUser.email
            ? { email: authUser.email, password }
            : null;
    if (!loginBody) return json({ error: "Member ID or password is incorrect." }, 401);

    const response = await fetch(url + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify(loginBody),
    });
    const session = await response.json().catch(() => null);
    if (!response.ok || !session?.access_token || !session?.refresh_token) {
      return json({ error: "Member ID or password is incorrect." }, 401);
    }
    return json({ session });
  } catch (error) {
    console.error("member-id-login failed:", error);
    return json({ error: "Member ID sign-in is temporarily unavailable." }, 500);
  }
});
