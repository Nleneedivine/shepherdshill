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

function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("") + "aA9!";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Unauthorized" }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const callerClient = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser(token);
    if (callerError || !callerData.user) return json({ error: "Unauthorized" }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const callerId = callerData.user.id;
    const [adminRole, superRole] = await Promise.all([
      admin.rpc("has_role", { _user_id: callerId, _role: "admin" }),
      admin.rpc("has_role", { _user_id: callerId, _role: "super_admin" }),
    ]);
    if (adminRole.data !== true && superRole.data !== true) {
      return json({ error: "Only administrators can create member login accounts." }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const memberId = typeof body.memberId === "string" ? body.memberId : "";
    if (!memberId) return json({ error: "Member ID is required." }, 400);

    const { data: member, error: memberError } = await admin.from("members")
      .select("id, member_code, first_name, last_name, email, phone_primary, branch_id, membership_status, registration_id")
      .eq("id", memberId).maybeSingle();
    if (memberError || !member) return json({ error: "Member record was not found." }, 404);
    if (member.membership_status !== "active") return json({ error: "Only active members can receive login accounts." }, 400);

    const fullName = [member.first_name, member.last_name].filter(Boolean).join(" ").trim();
    const email = typeof member.email === "string" && member.email.trim() ? member.email.trim().toLowerCase() : null;
    const phone = typeof member.phone_primary === "string" && member.phone_primary.trim() ? member.phone_primary.trim() : null;
    if (!phone) return json({ error: "A phone number is required for every member login account." }, 400);

    const { data: linkedProfile, error: linkedError } = await admin.from("profiles")
      .select("id, member_id").eq("member_id", memberId).maybeSingle();
    if (linkedError) return json({ error: "Could not check the member's existing login." }, 500);
    if (linkedProfile?.id) {
      return json({ ok: true, alreadyLinked: true, userId: linkedProfile.id, memberCode: member.member_code });
    }

    const matchingProfiles: Array<{ id: string; member_id: string | null }> = [];
    // Preserve the exact authenticated identity used for self-registration
    // (including Google OAuth) when the registration becomes a member.
    if (member.registration_id) {
      const { data: registration, error: registrationError } = await admin.from("member_registrations")
        .select("user_id").eq("id", member.registration_id).maybeSingle();
      if (registrationError) return json({ error: "Could not verify the original registration account." }, 500);
      if (registration?.user_id) {
        const { data: registrationProfile, error: profileLookupError } = await admin.from("profiles")
          .select("id, member_id").eq("id", registration.user_id).maybeSingle();
        if (profileLookupError) return json({ error: "Could not verify the registration profile." }, 500);
        if (registrationProfile) matchingProfiles.push(registrationProfile);
      }
    }
    if (email) {
      const { data } = await admin.from("profiles").select("id, member_id").ilike("email", email).limit(2);
      if (data) matchingProfiles.push(...data);
    }
    if (phone) {
      const { data } = await admin.from("profiles").select("id, member_id").eq("phone", phone).limit(2);
      if (data) matchingProfiles.push(...data);
    }
    const uniqueProfiles = Array.from(new Map(matchingProfiles.map((p) => [p.id, p])).values());
    if (uniqueProfiles.length > 1) {
      return json({ error: "The phone and email match different existing accounts. An administrator must review and link the correct account." }, 409);
    }

    let userId: string;
    if (uniqueProfiles.length === 1) {
      const existing = uniqueProfiles[0];
      if (existing.member_id && existing.member_id !== memberId) {
        return json({ error: "This phone or email is already linked to another member record. Resolve the duplicate before proceeding." }, 409);
      }
      userId = existing.id;
    } else if (email) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName, phone, member_id: memberId },
        redirectTo: (Deno.env.get("APP_URL") ?? "https://shepherdshill.lovable.app") + "/auth/reset-password",
      });
      if (error || !data.user) return json({ error: error?.message ?? "Could not send the account invitation." }, 400);
      userId = data.user.id;
      if (phone) {
        const { error: phoneError } = await admin.auth.admin.updateUserById(userId, { phone });
        if (phoneError) console.error("Phone could not be attached to invited account:", phoneError.message);
      }
    } else {
      const { data, error } = await admin.auth.admin.createUser({
        phone: phone!,
        password: randomPassword(),
        phone_confirm: false,
        user_metadata: { full_name: fullName, member_id: memberId },
      });
      if (error || !data.user) return json({ error: error?.message ?? "Could not create the phone login account." }, 400);
      userId = data.user.id;
    }

    const { error: profileError } = await admin.from("profiles").upsert({
      id: userId,
      member_id: memberId,
      branch_id: member.branch_id,
      full_name: fullName,
      email,
      phone,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (profileError) {
      return json({ error: "The login was created but could not be linked to the member record. Ask an administrator to retry account setup." }, 500);
    }

    return json({
      ok: true,
      userId,
      memberCode: member.member_code,
      activation: email ? "email_invitation_sent" : "phone_verification_required",
      message: email
        ? "The account is linked. A secure invitation has been sent to the member's email."
        : "The account is linked. The member must verify the registered phone number and set a password before first sign-in.",
    });
  } catch (error) {
    console.error("provision-member-account failed:", error);
    return json({ error: "Could not complete account setup. Please retry or contact the system administrator." }, 500);
  }
});
