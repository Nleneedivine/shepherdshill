import { supabase } from "@/integrations/supabase/client";
import { formatNigerianPhone } from "@/lib/nigeria";

const MEMBER_CODE_PATTERN = /^RCCG-SH-\\d{4}-\\d{4}$/i;

export async function signInWithIdentifier(identifier: string, password: string): Promise<void> {
  const value = identifier.trim();
  if (!value) throw new Error("Enter your email, phone number, or Member ID.");

  if (MEMBER_CODE_PATTERN.test(value)) {
    const { data, error } = await supabase.functions.invoke("member-id-login", {
      body: { memberCode: value.toUpperCase(), password },
    });
    if (error) throw error;
    if (!data?.session?.access_token || !data?.session?.refresh_token) {
      throw new Error(data?.error || "Member ID sign-in failed.");
    }
    const { error: sessionError } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (sessionError) throw sessionError;
    return;
  }

  const result = value.includes("@")
    ? await supabase.auth.signInWithPassword({ email: value.toLowerCase(), password })
    : await supabase.auth.signInWithPassword({ phone: formatNigerianPhone(value), password });
  if (result.error) throw result.error;
}
