import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Copy, LayoutDashboard, Link2, MessageCircle, Search, ShieldCheck, Trash2, UserRound, Users } from "lucide-react";
import { AppLayout, PageWrapper, Card, Button, Badge, EmptyState, StatCard, Spinner, Modal } from "@/components/ds";
import { REGISTRATION_DRAFT_KEY, SECTIONS, draftEmail, draftName, draftPhone, draftPhoto, draftCompleteness, isEmptyValue, isExpired, matchesFilter, progressBand, whatsappNumber, type DraftFilter } from "@/lib/draftRecovery";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToastContext } from "@/components/ds/Toast";
import { requireRoles, ADMIN_ROLES } from "@/lib/routeGuards";

export const Route = createFileRoute("/_authenticated/admin/drafts")({
  ssr: false,
  beforeLoad: () => requireRoles(ADMIN_ROLES),
  component: DraftsPage,
});

interface DraftRow {
  id: string;
  form_key: string;
  user_id: string | null;
  session_id: string | null;
  form_data: Record<string, unknown>;
  current_step: number;
  completeness_score: number;
  last_saved_at: string;
  created_at: string;
  expires_at: string | null;
}
interface DepartmentRow {
  id: string;
  name: string;
}
function fmtDate(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function fmtValue(v: unknown): string {
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" ? Object.values(x).filter(Boolean).join(" · ") : String(x))).join(", ");
  if (v && typeof v === "object") return Object.entries(v).filter(([, x]) => !isEmptyValue(x)).map(([k, x]) => `${k}: ${String(x)}`).join(", ");
  return String(v);
}

function fmtDepartmentValues(value: unknown, departmentNames: Record<string, string>): string {
  if (!Array.isArray(value)) return fmtValue(value);
  return value
    .map((id) => {
      if (id && typeof id === "object") return Object.values(id).filter(Boolean).join(" · ");
      const key = String(id);
      return departmentNames[key] ?? key;
    })
    .join(", ");
}

const FILTERS: { key: DraftFilter; label: string }[] = [
  { key: "all", label: "All drafts" },
  { key: "near_empty", label: "Near-empty" },
  { key: "partial", label: "Partially completed" },
  { key: "nearly_complete", label: "Nearly complete" },
  { key: "with_photo", label: "With photo" },
  { key: "missing_contact", label: "Missing contact" },
];

const BAND_STYLE = {
  near_empty: { label: "Near-empty", bar: "bg-slate-500", text: "text-slate-300" },
  partial: { label: "Partial", bar: "bg-amber-400", text: "text-amber-300" },
  nearly_complete: { label: "Nearly complete", bar: "bg-emerald-400", text: "text-emerald-300" },
} as const;

function Thumb({ src, name, size = 40 }: { src: string | null; name: string | null; size?: number }) {
  const initials = (name ?? "?").split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const cls = size > 60 ? "h-40 w-40 text-3xl" : "h-10 w-10 text-xs";
  return src ? (
    <img src={src} alt={name ? `Photo of ${name}` : "Applicant photo"} loading="lazy" decoding="async" className={`${cls} shrink-0 rounded-full object-cover border border-white/10`} />
  ) : (
    <div className={`${cls} shrink-0 rounded-full bg-white/5 border border-white/10 flex items-center justify-center font-semibold text-slate-400`}>
      {name ? initials : <UserRound size={16} />}
    </div>
  );
}

function DraftsPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { showToast } = useToastContext();
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [departmentNames, setDepartmentNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<DraftFilter>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [recoveringId, setRecoveringId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: err } = await supabase
        .from("form_drafts" as never)
        .select("id, form_key, user_id, session_id, form_data, current_step, completeness_score, last_saved_at, created_at, expires_at")
        .eq("form_key" as never, REGISTRATION_DRAFT_KEY as never)
        .order("last_saved_at", { ascending: false });
      if (err) throw err;
      setDrafts((data ?? []) as DraftRow[]);

      // Resolve saved department IDs for display only; never rewrite the original draft payload.
      const { data: departments, error: departmentsError } = await supabase
        .from("departments")
        .select("id, name");
      if (!departmentsError && departments) {
        setDepartmentNames(Object.fromEntries((departments as DepartmentRow[]).map((department) => [department.id, department.name])));
      }
    } catch {
      setError("Couldn't load drafts. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const counts = useMemo(() => {
    const c = {} as Record<DraftFilter, number>;
    for (const f of FILTERS) c[f.key] = drafts.filter((d) => matchesFilter(f.key, d)).length;
    return c;
  }, [drafts]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return drafts.filter((d) => {
      if (!matchesFilter(filter, d)) return false;
      if (!q) return true;
      const hay = [draftName(d.form_data), draftPhone(d.form_data), draftEmail(d.form_data)].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [drafts, filter, query]);

  const open = drafts.find((d) => d.id === openId) ?? null;

  const copyPhone = (phone: string) => {
    void navigator.clipboard.writeText(phone).then(
      () => showToast("Phone copied", "success"),
      () => showToast("Couldn't copy phone", "error"),
    );
  };

  const createRecoveryLink = async (draft: DraftRow) => {
    if (!user?.id) {
      showToast("Your admin session could not be verified. Please sign in again.", "error");
      return;
    }
    setRecoveringId(draft.id);
    try {
      const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
      const token = Array.from(tokenBytes, (b) => b.toString(16).padStart(2, "0")).join("");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

      const { error: restoreError } = await supabase.from("form_drafts" as never)
        .update({ expires_at: expiresAt, last_saved_at: new Date().toISOString() } as never)
        .eq("id" as never, draft.id as never);
      if (restoreError) throw restoreError;

      // Rotate prior links so only the newest link remains valid.
      await supabase.from("form_draft_recovery_tokens" as never)
        .update({ revoked_at: new Date().toISOString() } as never)
        .eq("draft_id" as never, draft.id as never)
        .is("revoked_at" as never, null as never);

      const { error: tokenError } = await supabase.from("form_draft_recovery_tokens" as never)
        .insert({ draft_id: draft.id, token_hash: tokenHash, created_by: user.id, expires_at: expiresAt } as never);
      if (tokenError) throw tokenError;

      const link = `${window.location.origin}/register?recover=${token}`;
      await navigator.clipboard.writeText(link);
      setDrafts((items) => items.map((item) => item.id === draft.id ? { ...item, expires_at: expiresAt } : item));
      showToast("Draft restored. Secure resume link copied.", "success");
    } catch {
      showToast("Couldn't create a recovery link. Please try again.", "error");
    } finally {
      setRecoveringId(null);
    }
  };

  const remove = async (id: string) => {
    try {
      const { error: err } = await supabase.from("form_drafts" as never).delete().eq("id" as never, id as never);
      if (err) throw err;
      setDrafts((d) => d.filter((x) => x.id !== id));
      setOpenId(null);
      setConfirmDelete(false);
      showToast("Draft deleted", "success");
    } catch {
      showToast("Couldn't delete draft", "error");
    }
  };

  return (
    <AppLayout
      title="Abandoned drafts"
      breadcrumb={[{ label: "Home", href: "/dashboard" }, { label: "Admin" }, { label: "Drafts" }]}
      navItems={[
        { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
        { label: "Members", href: "/members", icon: Users },
        { label: "Verifications", href: "/admin/verifications", icon: ShieldCheck },
      ]}
      userProfile={{
        name: user?.profile?.full_name ?? user?.email ?? "User",
        email: user?.email ?? "",
        onLogout: async () => { await logout(); navigate({ to: "/auth" }); },
      }}
    >
      <PageWrapper>
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">Abandoned registration drafts</h1>
          <p className="text-sm text-slate-400 mt-1">People who started registering but didn't finish. Expired drafts stay here so you can still follow up.</p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <StatCard label="Registration drafts" value={counts.all} />
          <StatCard label="Nearly complete" value={counts.nearly_complete} />
          <StatCard label="With photo" value={counts.with_photo} />
          <StatCard label="Missing contact" value={counts.missing_contact} />
        </div>

        <div className="flex flex-col gap-3 mb-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter drafts">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${filter === f.key ? "border-violet-400/60 bg-violet-500/20 text-white" : "border-white/10 bg-white/5 text-slate-400 hover:text-white"}`}
              >
                {f.label} <span className="ml-1 tabular-nums opacity-70">{counts[f.key]}</span>
              </button>
            ))}
          </div>
          <div className="relative lg:w-72">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, phone or email"
              aria-label="Search drafts"
              className="w-full rounded-xl border border-white/10 bg-white/5 py-2 pl-8 pr-3 text-sm text-white placeholder:text-slate-500 outline-hidden focus:border-violet-400/60"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Spinner /></div>
        ) : error ? (
          <EmptyState title="Something went wrong" description={error} />
        ) : visible.length === 0 ? (
          <EmptyState title="No drafts match" description="Try another filter or clear the search." />
        ) : (
          <ul className="space-y-2" aria-label="Registration drafts">
            {visible.map((d) => {
              const name = draftName(d.form_data);
              const phone = draftPhone(d.form_data);
              const email = draftEmail(d.form_data);
              const pct = draftCompleteness(d);
              const band = BAND_STYLE[progressBand(pct)];
              const expired = isExpired(d.expires_at);
              return (
                <li key={d.id}>
                  <Card className="!p-0">
                    <button
                      type="button"
                      onClick={() => { setOpenId(d.id); setConfirmDelete(false); }}
                      className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-3 p-4 text-left sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:items-center"
                    >
                      <Thumb src={draftPhoto(d.form_data)} name={name} />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{name ?? <span className="text-slate-500 italic">Anonymous</span>}</p>
                        <p className="text-xs text-slate-500">Saved {fmtDate(d.last_saved_at)}</p>
                      </div>
                      <div className="col-span-2 min-w-0 text-xs text-slate-400 sm:col-span-1">
                        <p className="truncate">{phone ?? <span className="text-slate-600">No phone</span>}</p>
                        <p className="truncate">{email ?? <span className="text-slate-600">No email</span>}</p>
                      </div>
                      <div className="col-span-2 min-w-0 sm:col-span-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className={band.text}>Step {d.current_step} of 6</span>
                          <span className="tabular-nums text-slate-400">{pct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-white/10">
                          <div className={`h-1.5 rounded-full ${band.bar}`} style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} />
                        </div>
                      </div>
                      <div className="col-span-2 flex gap-1.5 sm:col-span-1 sm:justify-end">
                        <Badge>{band.label}</Badge>
                        {expired && <Badge variant="warning">Expired · recoverable</Badge>}
                      </div>
                    </button>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </PageWrapper>

      <Modal isOpen={!!open} onClose={() => setOpenId(null)} title={open ? (draftName(open.form_data) ?? "Anonymous draft") : ""} size="lg">
        {open && (() => {
          const phone = draftPhone(open.form_data);
          const photo = draftPhoto(open.form_data);
          return (
            <div className="space-y-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <Thumb src={photo} name={draftName(open.form_data)} size={160} />
                <div className="min-w-0 space-y-1 text-sm text-slate-300">
                  <p>Last saved on <strong className="text-white">step {open.current_step} of 6</strong> · about {draftCompleteness(open)}% of fields filled</p>
                  <p className="text-xs text-slate-500">Started {fmtDate(open.created_at)} · Saved {fmtDate(open.last_saved_at)}</p>
                  {isExpired(open.expires_at) && <p className="text-xs text-amber-300">Expired for the applicant, but kept here for follow-up.</p>}
                  {phone && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      <Button size="sm" variant="secondary" onClick={() => copyPhone(phone)}><Copy size={14} className="mr-1.5" />Copy phone</Button>
                      <a href={`https://wa.me/${whatsappNumber(phone)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-xl bg-emerald-600/80 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-600">
                        <MessageCircle size={14} className="mr-1.5" />WhatsApp
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {SECTIONS.map((s, i) => {
                const data = (open.form_data[s.key] ?? {}) as Record<string, unknown>;
                const filled = s.fields.filter(([k]) => !isEmptyValue(data[k])).length;
                return (
                  <section key={s.key} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">{i + 1}. {s.label}{open.current_step === i + 1 && <span className="ml-2 text-xs font-normal text-violet-300">← last saved step</span>}</h3>
                      <span className="text-xs text-slate-500">{filled}/{s.fields.length} filled</span>
                    </div>
                    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
                      {s.fields.map(([k, label]) => {
                        const v = data[k];
                        const empty = isEmptyValue(v);
                        return (
                          <div key={k} className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2 text-xs">
                            <dt className="text-slate-500">{label}</dt>
                            <dd className={`min-w-0 break-words ${empty ? "text-rose-300/70 italic" : "text-slate-200"}`}>
                              {empty ? "Missing" : k === "photoPreview" ? "Uploaded (shown above)" : k === "departmentIds" ? fmtDepartmentValues(v, departmentNames) : fmtValue(v)}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </section>
                );
              })}

              <div className="border-t border-white/10 pt-3 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-left">
                  <Button size="sm" variant="secondary" onClick={() => void createRecoveryLink(open)} disabled={recoveringId === open.id}>
                    <Link2 size={14} className="mr-1.5" />{recoveringId === open.id ? "Creating link…" : "Restore & copy resume link"}
                  </Button>
                  <p className="mt-1 text-xs text-slate-500">Reopens the draft for 30 days. The applicant can resume on another device using this private link.</p>
                </div>
                <div className="text-right">
                {confirmDelete ? (
                  <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-slate-400">
                    <span>Permanently delete this draft? This can't be undone.</span>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
                    <Button size="sm" variant="danger" onClick={() => void remove(open.id)}>Delete draft</Button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center text-xs text-slate-500 hover:text-rose-300">
                    <Trash2 size={12} className="mr-1" />Delete draft…
                  </button>
                )}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </AppLayout>
  );
}
