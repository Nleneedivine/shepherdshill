import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Boxes, Plus, Power, Users as UsersIcon } from "lucide-react";
import { AdminShell } from "@/features/admin/AdminShell";
import { Card, Button, Badge, Input, Textarea, Modal, Spinner, EmptyState, StatCard } from "@/components/ds";
import { supabase } from "@/integrations/supabase/client";
import { useToastContext } from "@/components/ds/Toast";
import { requireRoles, ADMIN_ROLES } from "@/lib/routeGuards";

export const Route = createFileRoute("/_authenticated/admin/departments")({
  ssr: false,
  beforeLoad: () => requireRoles(ADMIN_ROLES),
  component: DepartmentsAdminPage,
});

interface LeadershipGroup { id: string; name: string; slug: string; }
interface LeaderAppointment { id: string; group_id: string; user_id: string; }
interface ProfileOption { id: string; full_name: string | null; email: string | null; }

interface DeptRow {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  is_active: boolean;
  member_count: number;
}

function DepartmentsAdminPage() {
  const { showToast } = useToastContext();
  const [rows, setRows] = useState<DeptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [leadershipGroups, setLeadershipGroups] = useState<LeadershipGroup[]>([]);
  const [appointments, setAppointments] = useState<LeaderAppointment[]>([]);
  const [profileOptions, setProfileOptions] = useState<ProfileOption[]>([]);
  const [leaderSelections, setLeaderSelections] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: depts }, { data: links }, { data: groups }, { data: leaders }, { data: profiles }] = await Promise.all([
      supabase.from("departments").select("id, name, description, icon, is_active").order("name"),
      supabase.from("department_members").select("department_id"),
      supabase.from("department_leadership_groups").select("id, name, slug").order("name"),
      supabase.from("department_leader_appointments").select("id, group_id, user_id").is("deactivated_at", null),
      supabase.from("profiles").select("id, full_name, email").order("full_name"),
    ]);
    setLeadershipGroups((groups ?? []) as LeadershipGroup[]);
    setAppointments((leaders ?? []) as LeaderAppointment[]);
    setProfileOptions((profiles ?? []) as ProfileOption[]);
    const counts = new Map<string, number>();
    for (const l of (links ?? []) as { department_id: string }[]) {
      counts.set(l.department_id, (counts.get(l.department_id) ?? 0) + 1);
    }
    setRows(
      ((depts ?? []) as Omit<DeptRow, "member_count">[]).map((d) => ({
        ...d,
        member_count: counts.get(d.id) ?? 0,
      })),
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      // TODO(Messaging): create a department channel here once the Messaging module exists.
      const { error } = await supabase
        .from("departments")
        .insert({ name: name.trim(), description: description.trim() || null } as never);
      if (error) throw error;
      showToast("Department created", "success");
      setOpen(false);
      setName("");
      setDescription("");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not create department", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (row: DeptRow) => {
    const { error } = await supabase
      .from("departments")
      .update({ is_active: !row.is_active } as never)
      .eq("id", row.id);
    if (error) {
      showToast(error.message, "error");
      return;
    }
    showToast(row.is_active ? "Department deactivated" : "Department reactivated", "success");
    await load();
  };

  const active = rows.filter((r) => r.is_active);

  return (
    <AdminShell
      title="Departments"
      crumb="Departments"
      description="Create, edit and deactivate the units and teams members can serve in."
      actions={<Button onClick={() => setOpen(true)}><Plus size={14} /> New department</Button>}
    >
      <Card className="mb-6">
        <h2 className="text-base font-semibold text-white mb-2">Department leadership</h2>
        <p className="text-xs text-slate-400 mb-4">Multiple people can lead a department. Evangelism and Evangelism and Follow-up share one leadership group.</p>
        {leadershipGroups.length === 0 ? <p className="text-sm text-slate-400">Leadership groups will appear after the database migration is applied.</p> : (
          <div className="space-y-3">
            {leadershipGroups.map((group) => {
              const leaders = appointments.filter((a) => a.group_id === group.id);
              return <div key={group.id} className="rounded-xl border border-white/10 p-3">
                <div className="font-medium text-white">{group.name}</div>
                <div className="text-xs text-slate-500 mb-3">{leaders.length} active leader(s)</div>
                {leaders.map((leader) => {
                  const person = profileOptions.find((p) => p.id === leader.user_id);
                  return <div key={leader.id} className="flex justify-between items-center py-2 border-t border-white/10">
                    <span className="text-sm text-slate-200">{person?.full_name || person?.email || leader.user_id}</span>
                    <Button size="sm" variant="secondary" onClick={async () => {
                      const { error } = await supabase.rpc("set_department_leader" as never, { p_group_id: group.id, p_user_id: leader.user_id, p_active: false } as never);
                      if (error) showToast(error.message, "error");
                      else { showToast("Leader deactivated", "success"); await load(); }
                    }}>Deactivate</Button>
                  </div>;
                })}
                <div className="flex gap-2 mt-3">
                  <select value={leaderSelections[group.id] ?? ""} onChange={(event) => setLeaderSelections((current) => ({ ...current, [group.id]: event.target.value }))} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0D1117] px-3 py-2 text-sm text-white">
                    <option value="">Select a person...</option>
                    {profileOptions.filter((p) => !leaders.some((a) => a.user_id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email || p.id}</option>)}
                  </select>
                  <Button size="sm" disabled={!leaderSelections[group.id]} onClick={async () => {
                    const selectedUserId = leaderSelections[group.id];
                    if (!selectedUserId) return;
                    const { error } = await supabase.rpc("set_department_leader" as never, { p_group_id: group.id, p_user_id: selectedUserId, p_active: true } as never);
                    if (error) showToast(error.message, "error");
                    else {
                      showToast("Leader appointed", "success");
                      setLeaderSelections((current) => ({ ...current, [group.id]: "" }));
                      await load();
                    }
                  }}>Appoint</Button>
                </div>
              </div>;
            })}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <StatCard label="Departments" value={rows.length} />
        <StatCard label="Active" value={active.length} />
        <StatCard label="Assignments" value={rows.reduce((a, r) => a + r.member_count, 0)} />
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Spinner /></div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Boxes size={40} className="text-slate-400" />}
          title="No departments yet"
          description="Create your first department to start assigning members."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {rows.map((r) => (
            <Card key={r.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-white font-semibold truncate">{r.name}</h3>
                    <Badge variant={r.is_active ? "success" : "warning"}>
                      {r.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  {r.description && <p className="text-xs text-slate-400 mt-1">{r.description}</p>}
                  <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-400">
                    <UsersIcon size={12} /> {r.member_count} member{r.member_count === 1 ? "" : "s"}
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void toggle(r)}>
                  <Power size={14} /> {r.is_active ? "Deactivate" : "Activate"}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="New department"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={create} loading={saving} disabled={!name.trim()}>Create</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <Input label="Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Choir" />
          <Textarea label="Description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        </div>
      </Modal>
    </AdminShell>
  );
}
