import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { Transpiler } from "bun";

// Execute the deployed handler's source with an in-memory database; no live drafts are written.
const source = readFileSync(new URL("../supabase/functions/recover-registration-draft/index.ts", import.meta.url), "utf8");
const js = new Transpiler({ loader: "ts" }).transformSync(source.replace(/^import .*createClient.*;\n/m, ""));
const token = "a".repeat(64);
const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), b => b.toString(16).padStart(2, "0")).join("");
async function invoke(options: { expires?: string; revoked?: string | null; key?: string; token?: unknown; databaseError?: boolean } = {}) {
  let handler: ((r: Request) => Promise<Response>) | undefined;
  const recovery = { id: "test-link", draft_id: "test-draft", token_hash: hash, expires_at: options.expires ?? "2099-01-01T00:00:00Z", revoked_at: options.revoked ?? null };
  const draft = { id: "test-draft", form_key: options.key ?? "registration", form_data: { personal: { firstName: "Synthetic" } }, current_step: 3, expires_at: "2000-01-01T00:00:00Z" };
  const createClient = () => ({ from(table: string) {
    let rows = [table === "form_drafts" ? draft : recovery] as Record<string, unknown>[];
    const query = {
      select() { return query; },
      eq(key: string, value: unknown) { rows = rows.filter(r => r[key] === value); return query; },
      is(key: string, value: unknown) { rows = rows.filter(r => r[key] === value); return query; },
      gt(key: string, value: string) { rows = rows.filter(r => String(r[key]) > value); return query; },
      async maybeSingle() { return { data: rows[0] ?? null, error: options.databaseError ? { message: "private diagnostic" } : null }; },
    };
    return query;
  } });
  runInNewContext(js, { createClient, crypto, TextEncoder, Uint8Array, Response, Deno: { env: { get: () => "test-only" }, serve: (fn: typeof handler) => { handler = fn; } } });
  if (!handler) throw new Error("Handler was not registered");
  return handler(new Request("https://test.invalid/recover", { method: "POST", body: JSON.stringify({ token: options.token ?? token }) }));
}
describe("registration recovery bearer-token rules", () => {
  test("valid token recovers an expired registration draft without an auth header", async () => {
    const response = await invoke();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ formData: { personal: { firstName: "Synthetic" } }, currentStep: 3 });
  });
  test("malformed token is rejected", async () => { expect((await invoke({ token: "invalid" })).status).toBe(400); });
  test("unknown token is rejected", async () => { expect((await invoke({ token: "b".repeat(64) })).status).toBe(404); });
  test("expired token is rejected", async () => { expect((await invoke({ expires: "2000-01-01T00:00:00Z" })).status).toBe(404); });
  test("revoked token is rejected", async () => { expect((await invoke({ revoked: "2026-01-01T00:00:00Z" })).status).toBe(404); });
  test("non-registration draft is rejected", async () => { expect((await invoke({ key: "other" })).status).toBe(404); });
  test("database error never returns draft content", async () => { const r = await invoke({ databaseError: true }); expect(r.status).toBe(404); expect(Object.keys(await r.json())).toEqual(["error"]); });
});
