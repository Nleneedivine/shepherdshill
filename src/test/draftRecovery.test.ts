import { describe, expect, test } from "bun:test";
import { matchesFilter, progressBand, whatsappNumber, isExpired, draftPhone } from "../lib/draftRecovery";

describe("draft recovery", () => {
  test("progress bands", () => {
    expect(progressBand(10)).toBe("near_empty");
    expect(progressBand(50)).toBe("partial");
    expect(progressBand(80)).toBe("nearly_complete");
  });
  test("missing contact means no phone and no email", () => {
    expect(matchesFilter("missing_contact", { form_data: { contact: {} }, completeness_score: 0 })).toBe(true);
    expect(matchesFilter("missing_contact", { form_data: { contact: { email: "a@b.co" } }, completeness_score: 0 })).toBe(false);
  });
  test("photo filter ignores empty preview", () => {
    expect(matchesFilter("with_photo", { form_data: { personal: { photoPreview: "" } }, completeness_score: 0 })).toBe(false);
    expect(matchesFilter("with_photo", { form_data: { personal: { photoPreview: "data:image/png;base64,AA" } }, completeness_score: 0 })).toBe(true);
  });
  test("phone and whatsapp", () => {
    expect(draftPhone({ contact: { phonePrimary: "12" } })).toBeNull();
    expect(whatsappNumber("0803 123 4567")).toBe("2348031234567");
  });
  test("expiry is a label only", () => {
    expect(isExpired("2000-01-01T00:00:00Z")).toBe(true);
    expect(isExpired(null)).toBe(false);
  });
});

test("completeness falls back to filled fields when stored score is 0", async () => {
  const { draftCompleteness } = await import("../lib/draftRecovery");
  expect(draftCompleteness({ form_data: {}, completeness_score: 0 })).toBe(0);
  expect(draftCompleteness({ form_data: { personal: { firstName: "A" } }, completeness_score: 0 }) > 0).toBe(true);
  expect(draftCompleteness({ form_data: {}, completeness_score: 90 })).toBe(90);
});
