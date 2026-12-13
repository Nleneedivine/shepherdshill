import { supabase } from "@/integrations/supabase/client";
import { nextMemberCode } from "@/lib/memberCode";

export interface ApprovalInput {
  submissionId: string;
  editedData?: Record<string, unknown>;
  confirmedFamilyLinks?: string[];
  confirmedCellGroupId?: string;
}

export interface ApprovalResult {
  success: boolean;
  memberId?: string;
  memberCode?: string;
  accountSetupMessage?: string;
  error?: string;
}

/** Member codes are church-wide: RCCG-SH-YYYY-NNNN. */
export async function generateMemberCode(): Promise<string> {
  return nextMemberCode();
}


export async function approveSubmission(input: ApprovalInput): Promise<ApprovalResult> {
  try {
    // Idempotency guard
    const { data: existing } = await supabase
      .from("member_registrations")
      .select("created_member_id")
      .eq("id", input.submissionId)
      .maybeSingle();
    const existingId = (existing as { created_member_id?: string | null } | null)?.created_member_id;
    if (existingId) {
      const { data: mem } = await supabase.from("members").select("id, member_code").eq("id", existingId).maybeSingle();
      const { data: accountResult, error: accountError } = await supabase.functions.invoke(
        "provision-member-account",
        { body: { memberId: existingId } },
      );
      return {
        success: true,
        memberId: existingId,
        memberCode: (mem as { member_code?: string | null } | null)?.member_code ?? undefined,
        accountSetupMessage: accountError?.message || accountResult?.error || accountResult?.message,
      };
    }

    // Apply edits before running the RPC
    if (input.editedData && Object.keys(input.editedData).length) {
      await supabase.from("member_registrations").update(input.editedData as never).eq("id", input.submissionId);
    }

    const { data, error } = await supabase.rpc("approve_member_submission", {
      p_submission_id: input.submissionId,
      p_edited: (input.editedData as never) ?? {},
      ...(input.confirmedCellGroupId ? { p_confirmed_cell_group_id: input.confirmedCellGroupId } : {}),
    } as never);

    if (error) return { success: false, error: error.message };
    const row = Array.isArray(data) ? data[0] : data;
    const memberId = (row as { member_id?: string } | null)?.member_id;
    const memberCode = (row as { member_code?: string } | null)?.member_code;
    if (!memberId) return { success: false, error: "Approval did not return a member id." };

    // Link the account that submitted this registration (including Google OAuth)
    // to the newly approved member. Approval remains complete if account setup needs retry.
    let accountSetupMessage: string | undefined;
    const { data: accountResult, error: accountError } = await supabase.functions.invoke(
      "provision-member-account",
      { body: { memberId } },
    );
    if (accountError || accountResult?.error) {
      accountSetupMessage = accountError?.message || accountResult?.error || "Member login setup needs administrator review.";
    } else {
      accountSetupMessage = accountResult?.message;
    }

    // Fire and forget welcome notification (edge fn may not exist yet)
    try {
      await supabase.functions.invoke("send-welcome-notification", { body: { memberId } });
    } catch {
      /* non-fatal */
    }

    return { success: true, memberId, memberCode, accountSetupMessage };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Approval failed" };
  }
}
