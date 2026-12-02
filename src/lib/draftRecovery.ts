export const REGISTRATION_DRAFT_KEY = "registration";

export type DraftData = Record<string, unknown>;
export type DraftFilter = "all" | "near_empty" | "partial" | "nearly_complete" | "with_photo" | "missing_contact";

export const SECTIONS: { key: string; label: string; fields: [string, string][] }[] = [
  { key: "personal", label: "Personal", fields: [["firstName", "First name"], ["middleName", "Middle name"], ["lastName", "Last name"], ["preferredName", "Preferred name"], ["dob", "Date of birth"], ["gender", "Gender"], ["photoPreview", "Photo"]] },
  { key: "contact", label: "Contact", fields: [["phonePrimary", "Primary phone"], ["phoneSecondary", "Secondary phone"], ["email", "Email"], ["address", "Address"], ["city", "City"], ["state", "State"], ["country", "Country"]] },
  { key: "family", label: "Family", fields: [["maritalStatus", "Marital status"], ["spouseName", "Spouse name"], ["spousePhone", "Spouse phone"], ["spouseIsMember", "Spouse is member"], ["children", "Children"], ["otherFamilyMembers", "Other family"]] },
  { key: "spiritual", label: "Spiritual", fields: [["salvation", "Salvation"], ["baptised", "Baptised"], ["baptismalClass", "Baptismal class"], ["believersClass", "Believers class"], ["workerTraining", "Worker training"], ["otherTraining", "Other training"]] },
  { key: "churchLife", label: "Church life", fields: [["membershipStage", "Membership stage"], ["attendanceDuration", "Attending for"], ["howHeard", "How they heard"], ["cellGroupText", "House Fellowship"], ["departmentIds", "Departments"], ["roleTitle", "Role"]] },
  { key: "consent", label: "Consent", fields: [["infoAccurate", "Info accurate"], ["churchUse", "Church use"], ["photoConsent", "Photo consent"], ["attendanceTrackingAcknowledged", "Attendance tracking"]] },
];

function section(d: DraftData, k: string): Record<string, unknown> {
  const s = d[k];
  return s && typeof s === "object" ? (s as Record<string, unknown>) : {};
}
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function isEmptyValue(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v).length === 0;
  return false;
}

export function draftName(d: DraftData): string | null {
  const p = section(d, "personal");
  return [str(p["firstName"]), str(p["lastName"])].filter(Boolean).join(" ") || null;
}
export function draftPhoto(d: DraftData): string | null {
  const v = str(section(d, "personal")["photoPreview"]);
  return v.startsWith("data:image/") || v.startsWith("http") ? v : null;
}
export function draftEmail(d: DraftData): string | null {
  return str(section(d, "contact")["email"]) || null;
}
/** Returns a phone only when it has enough digits to be dialable. */
export function draftPhone(d: DraftData): string | null {
  const v = str(section(d, "contact")["phonePrimary"]);
  return v.replace(/\D/g, "").length >= 7 ? v : null;
}
/** wa.me needs international digits; Nigerian local 0XXXXXXXXXX becomes 234XXXXXXXXXX. */
export function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) return "234" + digits.slice(1);
  return digits;
}

export function progressBand(score: number): "near_empty" | "partial" | "nearly_complete" {
  if (score < 25) return "near_empty";
  if (score >= 75) return "nearly_complete";
  return "partial";
}

export function matchesFilter(f: DraftFilter, d: { form_data: DraftData; completeness_score: number }): boolean {
  switch (f) {
    case "all": return true;
    case "with_photo": return !!draftPhoto(d.form_data);
    case "missing_contact": return !draftPhone(d.form_data) && !draftEmail(d.form_data);
    default: return progressBand(draftCompleteness(d)) === f;
  }
}

export function isExpired(expiresAt: string | null | undefined, now = Date.now()): boolean {
  return !!expiresAt && new Date(expiresAt).getTime() < now;
}

/** Stored completeness_score is often 0 on autosaved drafts, so fall back to the share of key fields filled. */
export function draftCompleteness(d: { form_data: DraftData; completeness_score: number }): number {
  const fields = SECTIONS.flatMap((s) => s.fields.map(([k]) => section(d.form_data, s.key)[k]));
  const pct = Math.round((fields.filter((v) => !isEmptyValue(v) && v !== false).length / fields.length) * 100);
  return Math.max(d.completeness_score, pct);
}
