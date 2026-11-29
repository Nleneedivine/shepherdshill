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

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: depts }, { data: links }] = await Promise.all([
      supabase.from("departments").select("id, name, description, icon, is_active").order("name"),
      supabase.from("department_members").select("department_id"),
    ]);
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
      <DepartmentLeadershipPanel />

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


function DepartmentLeadershipPanel() {
  const { showToast } = useToastContext();
  const [departments, setDepartments] = useState<{id:string;name:string}[]>([]);
  const [profiles, setProfiles] = useState<{id:string;full_name:string|null;email:string|null}[]>([]);
  const [leaders, setLeaders] = useState<Record<string,{leader_ids:string[];user_id:string;full_name:string;email:string|null;is_active:boolean}[]>>({});
  const [selected, setSelected] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState(true);
  const load = useCallback(async () => {
    setBusy(true);
    const [{data: depts,error: deptError},{data: people,error: peopleError}] = await Promise.all([
      supabase.from("departments").select("id,name").eq("is_active",true).order("name"),
      supabase.from("profiles").select("id,full_name,email").order("full_name"),
    ]);
    if (deptError || peopleError) { showToast(deptError?.message || peopleError?.message || "Could not load leadership data","error"); setBusy(false); return; }
    const all = (depts ?? []) as {id:string;name:string}[];
    setDepartments(all);
    setProfiles((people ?? []) as {id:string;full_name:string|null;email:string|null}[]);
    const evangelism = all.filter(d => ["evangelism","evangelism and follow-up"].includes(d.name.trim().toLowerCase()));
    const groups = [...all.filter(d => !["evangelism","evangelism and follow-up"].includes(d.name.trim().toLowerCase())), ...(evangelism.length ? [{id:evangelism.find(d=>d.name.trim().toLowerCase()==="evangelism and follow-up")?.id || evangelism[0].id,name:"Evangelism and Follow-up"}] : [])];
    const results: Record<string,{leader_ids:string[];user_id:string;full_name:string;email:string|null;is_active:boolean}[]> = {};
    for (const group of groups) {
      const sourceIds = group.name === "Evangelism and Follow-up" ? evangelism.map(d=>d.id) : [group.id];
      const rows = (await Promise.all(sourceIds.map(async id => {
        const {data,error} = await supabase.rpc("get_department_leaders",{p_department_id:id});
        if (error) throw error;
        return (data ?? []) as {leader_id:string;user_id:string;full_name:string;email:string|null;is_active:boolean}[];
      }))).flat();
      const unique = new Map<string,{leader_ids:string[];user_id:string;full_name:string;email:string|null;is_active:boolean}>();
      rows.forEach(row => {
        const existing = unique.get(row.user_id);
        if (existing) {
          existing.leader_ids.push(row.leader_id);
          existing.is_active = existing.is_active || row.is_active;
        } else {
          unique.set(row.user_id,{leader_ids:[row.leader_id],user_id:row.user_id,full_name:row.full_name,email:row.email,is_active:row.is_active});
        }
      });
      results[group.id] = [...unique.values()];
    }
    setLeaders(results);
    setBusy(false);
  }, [showToast]);
  useEffect(() => { void load().catch(err => { showToast(err instanceof Error ? err.message : "Could not load leaders","error"); setBusy(false); }); }, [load]);
  const groups = [...departments.filter(d => !["evangelism","evangelism and follow-up"].includes(d.name.trim().toLowerCase())), ...(departments.some(d => ["evangelism","evangelism and follow-up"].includes(d.name.trim().toLowerCase())) ? [{id:departments.find(d=>d.name.trim().toLowerCase()==="evangelism and follow-up")?.id || departments.find(d=>d.name.trim().toLowerCase()==="evangelism")!.id,name:"Evangelism and Follow-up"}] : [])];
  const appoint = async (departmentId:string) => {
    const userId = selected[departmentId];
    if (!userId) return;
    const {error} = await supabase.rpc("appoint_department_leader",{p_department_id:departmentId,p_user_id:userId});
    if (error) { showToast(error.message,"error"); return; }
    showToast("Department leader appointed","success");
    setSelected(current=>({...current,[departmentId]:""}));
    await load();
  };
  const deactivate = async (leaderIds:string[]) => {
    for (const leaderId of leaderIds) {
      const {error} = await supabase.rpc("set_department_leader_active",{p_leader_id:leaderId,p_active:false});
      if (error) { showToast(error.message,"error"); return; }
    }
    showToast("Department leader deactivated","success");
    await load();
  };
  return <Card className="mb-6">
    <h2 className="text-base font-semibold text-white mb-1">Department leadership</h2>
    <p className="text-xs text-slate-400 mb-4">Appoint leaders independently of department membership. Evangelism and Evangelism and Follow-up share one leadership team and use the existing department-leader records.</p>
    {busy ? <div className="flex justify-center py-6"><Spinner /></div> : <div className="space-y-3">
      {groups.map(group => {
        const active = (leaders[group.id] ?? []).filter(l=>l.is_active);
        return <div key={group.id} className="rounded-xl border border-white/10 p-3">
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-white">{group.name}</h3><Badge variant="success">{active.length} active</Badge></div>
          {active.map(leader=><div key={leader.user_id} className="flex items-center justify-between gap-3 border-t border-white/10 py-2 mt-2">
            <span className="text-sm text-slate-200">{leader.full_name || leader.email || leader.user_id}</span>
            <Button size="sm" variant="secondary" onClick={()=>void deactivate(leader.leader_ids)}>Deactivate</Button>
          </div>)}
          <div className="flex gap-2 mt-3">
            <select value={selected[group.id] ?? ""} onChange={e=>setSelected(current=>({...current,[group.id]:e.target.value}))} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#0D1117] px-3 py-2 text-sm text-white">
              <option value="">Select a person...</option>
              {profiles.filter(p=>!active.some(l=>l.user_id===p.id)).map(p=><option key={p.id} value={p.id}>{p.full_name || p.email || p.id}</option>)}
            </select>
            <Button size="sm" disabled={!selected[group.id]} onClick={()=>void appoint(group.id)}>Appoint</Button>
          </div>
        </div>;
      })}
    </div>}
  </Card>;
}
