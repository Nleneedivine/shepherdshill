import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, BarChart3, Clock3, Phone, RefreshCw, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Card } from "@/components/ds";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/follow-up/leadership")({
  ssr: false,
  component: FollowUpLeadershipDashboard,
});

type Overview = { open_assignments:number; overdue_assignments:number; completed_assignments:number; call_attempts:number; attention_reports:number; active_workers:number };
type Worker = { user_id:string; full_name:string; email:string; open_assignments:number; overdue_assignments:number; completed_assignments:number; call_attempts:number; last_call_at:string|null };
type WorkerOption = { user_id:string; full_name:string; email:string|null };
type QueueCandidate = { member_id:string; first_name:string; last_name:string; phone_primary:string|null; membership_stage:string|null };
type Assignment = { assignment_id:string; member_id:string; member_name:string; phone_primary:string|null; membership_stage:string; assigned_to:string; worker_name:string; assigned_by_name:string; due_date:string|null; status:string; notes:string|null; assigned_at:string; last_call_at:string|null; last_call_outcome:string|null; last_call_status:string|null; next_follow_up_date:string|null };
type Call = { call_id:string; member_id:string; member_name:string; phone_primary:string|null; worker_name:string; call_date:string; outcome:string; status:string; notes:string|null; next_follow_up_date:string|null; needs_attention:boolean };

function FollowUpLeadershipDashboard() {
  const queryClient = useQueryClient();
  const [days,setDays] = useState(30);
  const [view,setView] = useState<"open"|"completed">("open");
  const [attentionOnly,setAttentionOnly] = useState(false);
  const [workerSelections,setWorkerSelections] = useState<Record<string,string>>({});
  const [dueDateSelections,setDueDateSelections] = useState<Record<string,string>>({});
  const [noteSelections,setNoteSelections] = useState<Record<string,string>>({});
  const [reassigningId,setReassigningId] = useState<string|null>(null);
  const [assignmentFeedback,setAssignmentFeedback] = useState<string|null>(null);
  const [targetType,setTargetType] = useState<"first_timer"|"existing_member">("first_timer");
  const [candidateSearch,setCandidateSearch] = useState("");
  const [selectedMemberId,setSelectedMemberId] = useState("");
  const [newAssignedTo,setNewAssignedTo] = useState("");
  const [newDueDate,setNewDueDate] = useState("");
  const [newAssignmentNote,setNewAssignmentNote] = useState("");
  const [creatingAssignment,setCreatingAssignment] = useState(false);
  const overview = useQuery({queryKey:["fu-leadership-overview",days],queryFn:async()=>{const {data,error}=await supabase.rpc("get_follow_up_leadership_overview",{p_days:days});if(error)throw error;return (data?.[0] ?? null) as Overview|null;}});
  const workers = useQuery({queryKey:["fu-leadership-workers",days],queryFn:async()=>{const {data,error}=await supabase.rpc("get_follow_up_leadership_workers",{p_days:days});if(error)throw error;return (data ?? []) as Worker[];}});
  const eligibleWorkers = useQuery({queryKey:["fu-leadership-eligible-workers"],queryFn:async()=>{const {data,error}=await supabase.rpc("get_follow_up_workers" as never);if(error)throw error;return (data ?? []) as unknown as WorkerOption[];}});
  const unassignedMembers = useQuery({queryKey:["fu-leadership-unassigned-members",targetType,candidateSearch],queryFn:async()=>{const {data,error}=await supabase.rpc("get_follow_up_queue_page",{p_stage:targetType==="first_timer"?"first_timer":"all",p_search:candidateSearch.trim()||null,p_contact_filter:"all",p_limit:100,p_offset:0} as never);if(error)throw error;return (data ?? []) as QueueCandidate[];}});
  const assignments = useQuery({queryKey:["fu-leadership-assignments",view,days],queryFn:async()=>{const {data,error}=await supabase.rpc("get_follow_up_leadership_assignments",{p_view:view,p_days:days,p_limit:100});if(error)throw error;return (data ?? []) as Assignment[];}});
  const openAssignments = useQuery({queryKey:["fu-leadership-open-assignments"],queryFn:async()=>{const {data,error}=await supabase.rpc("get_follow_up_leadership_assignments",{p_view:"open",p_days:days,p_limit:200});if(error)throw error;return (data ?? []) as Assignment[];}});
  const calls = useQuery({queryKey:["fu-leadership-calls",days,attentionOnly],queryFn:async()=>{const {data,error}=await supabase.rpc("get_follow_up_leadership_calls",{p_days:days,p_attention_only:attentionOnly,p_limit:100});if(error)throw error;return (data ?? []) as Call[];}});
  const isLoading=overview.isLoading||workers.isLoading||assignments.isLoading||calls.isLoading||eligibleWorkers.isLoading||openAssignments.isLoading;
  const error=overview.error||workers.error||assignments.error||calls.error||eligibleWorkers.error||openAssignments.error;
  const availableMembers=(unassignedMembers.data??[]).filter(member=>(targetType==="first_timer"?member.membership_stage==="first_timer":member.membership_stage!=="first_timer")&&!(openAssignments.data??[]).some(a=>a.member_id===member.member_id&&a.status==="open"));
  const refresh=()=>{void Promise.all([overview.refetch(),workers.refetch(),assignments.refetch(),calls.refetch(),eligibleWorkers.refetch()]);};
  const saveAssignment = async (assignment: Assignment) => {
    const assignedTo = workerSelections[assignment.assignment_id] || assignment.assigned_to;
    if (!assignedTo) { setAssignmentFeedback("Choose a Follow-Up worker first."); return; }
    setReassigningId(assignment.assignment_id);
    setAssignmentFeedback(null);
    const { error } = await supabase.rpc("assign_follow_up" as never, {
      p_member_id: assignment.member_id,
      p_assigned_to: assignedTo,
      p_due_date: dueDateSelections[assignment.assignment_id] || assignment.due_date || null,
      p_notes: noteSelections[assignment.assignment_id] ?? assignment.notes ?? null,
    } as never);
    setReassigningId(null);
    if (error) { setAssignmentFeedback(`Could not update ${assignment.member_name}: ${error.message}`); return; }
    setAssignmentFeedback(`Assignment updated for ${assignment.member_name}.`);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["fu-leadership-assignments"] }),
      queryClient.invalidateQueries({ queryKey: ["my-follow-up-assignments"] }),
      queryClient.invalidateQueries({ queryKey: ["follow-up-queue"] }),
      overview.refetch(), workers.refetch(), assignments.refetch(),
    ]);
  };
  const createAssignment = async () => {
    if (!selectedMemberId) { setAssignmentFeedback("Search for and select a member first."); return; }
    if (!newAssignedTo) { setAssignmentFeedback("Choose a Follow-Up worker."); return; }
    setCreatingAssignment(true); setAssignmentFeedback(null);
    const { error } = await supabase.rpc("assign_follow_up", { p_member_id:selectedMemberId, p_assigned_to:newAssignedTo, p_due_date:newDueDate||null, p_notes:newAssignmentNote.trim()||null } as never);
    setCreatingAssignment(false);
    if (error) { setAssignmentFeedback(`Could not create assignment: ${error.message}`); return; }
    setAssignmentFeedback("Follow-up successfully assigned.");
    setCandidateSearch(""); setSelectedMemberId(""); setNewAssignedTo(""); setNewDueDate(""); setNewAssignmentNote("");
    await Promise.all([queryClient.invalidateQueries({queryKey:["fu-leadership-assignments"]}),queryClient.invalidateQueries({queryKey:["my-follow-up-assignments"]}),queryClient.invalidateQueries({queryKey:["follow-up-queue"]}),overview.refetch(),workers.refetch(),assignments.refetch()]);
  };
  const stat=(label:string,value:number|undefined,icon:ReactNode)=> <Card><div className="flex items-center gap-2 text-xs text-slate-400">{icon}{label}</div><div className="mt-2 text-2xl font-bold text-white">{value ?? "—"}</div></Card>;
  return <main className="min-h-screen px-4 py-6 text-white" style={{backgroundColor:"#080c16"}}>
    <div className="mx-auto max-w-6xl">
      <Link to="/follow-up" className="mb-4 inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white"><ArrowLeft size={14}/> Follow-Up Hub</Link>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Evangelism & Follow-up Leadership</h1><p className="mt-1 text-sm text-slate-400">Oversight of assignments, call reports and team workload.</p></div>
        <div className="flex items-center gap-2"><select value={days} onChange={e=>setDays(Number(e.target.value))} className="rounded-lg border border-white/15 bg-[#0D1117] px-3 py-2 text-sm"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 180 days</option></select><Button type="button" variant="secondary" onClick={refresh}><RefreshCw size={15} className="mr-2"/>Refresh</Button></div>
      </div>
      {isLoading && <p className="py-10 text-center text-sm text-slate-400">Loading leadership reports…</p>}
      {error && <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-4 text-sm text-rose-200"><AlertCircle className="mr-2 inline" size={17}/>You do not have access to this dashboard, or the leadership reports could not be loaded. Access is limited to administrators and appointed Evangelism/Follow-up leaders.</div>}
      {!isLoading&&!error&&overview.data&&<>
        <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
          {stat("Active workers",overview.data.active_workers,<Users size={15}/>)}{stat("Open assignments",overview.data.open_assignments,<Clock3 size={15}/>)}{stat("Overdue assignments",overview.data.overdue_assignments,<AlertCircle size={15}/>)}{stat("Completed assignments",overview.data.completed_assignments,<BarChart3 size={15}/>)}{stat("Call attempts",overview.data.call_attempts,<Phone size={15}/>)}{stat("Reports needing attention",overview.data.attention_reports,<AlertCircle size={15}/>)}
        </section>
        <Card className="mb-5">
          <div className="mb-3"><h2 className="font-semibold">Assign a follow-up</h2><p className="mt-1 text-xs text-slate-400">Find an active member who does not already have an open assignment, then appoint a worker.</p></div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="md:col-span-2"><p className="mb-2 text-xs text-slate-400">Who needs follow-up?</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>{setTargetType("first_timer");setCandidateSearch("");setSelectedMemberId("");}} className={`rounded-lg border px-3 py-3 text-left text-sm ${targetType==="first_timer"?"border-amber-400/60 bg-amber-400/10 text-white":"border-white/10 bg-white/[0.02] text-slate-400"}`}><span className="block font-medium">First Timer</span><span className="mt-1 block text-xs opacity-70">New visitors and first-time guests</span></button><button type="button" onClick={()=>{setTargetType("existing_member");setCandidateSearch("");setSelectedMemberId("");}} className={`rounded-lg border px-3 py-3 text-left text-sm ${targetType==="existing_member"?"border-amber-400/60 bg-amber-400/10 text-white":"border-white/10 bg-white/[0.02] text-slate-400"}`}><span className="block font-medium">Existing Member</span><span className="mt-1 block text-xs opacity-70">Visitors, members and church workers</span></button></div></div><label className="text-xs text-slate-400 md:col-span-2">Optional search — {targetType==="first_timer"?"first timers":"existing members and workers"}<input value={candidateSearch} onChange={e=>{setCandidateSearch(e.target.value);setSelectedMemberId("");}} placeholder="Search by name or phone, or leave blank to browse the list" className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white placeholder:text-slate-600"/></label>
            <label className="text-xs text-slate-400 md:col-span-2">Select {targetType==="first_timer"?"a first timer":"an existing member or worker"}<select value={selectedMemberId} onChange={e=>setSelectedMemberId(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white"><option value="">Choose a person</option>{availableMembers.map(member=><option key={member.member_id} value={member.member_id}>{member.first_name} {member.last_name}{member.phone_primary?` · ${member.phone_primary}`:""} · {(member.membership_stage??"").replaceAll("_"," ")}</option>)}</select>{unassignedMembers.isLoading&&<span className="mt-1 block">Loading people…</span>}{!unassignedMembers.isLoading&&availableMembers.length===0&&<span className="mt-1 block">{candidateSearch.trim()?"No matching unassigned person found. Try another search.":"No unassigned active person found in this category."}</span>}</label>
            <label className="text-xs text-slate-400">Assign worker<select value={newAssignedTo} onChange={e=>setNewAssignedTo(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white"><option value="">Choose a Follow-Up worker</option>{(eligibleWorkers.data??[]).map(worker=><option key={worker.user_id} value={worker.user_id}>{worker.full_name}</option>)}</select></label>
            <label className="text-xs text-slate-400">Due date (optional)<input type="date" value={newDueDate} onChange={e=>setNewDueDate(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white"/></label>
            <label className="text-xs text-slate-400 md:col-span-2">Instructions for the worker (optional)<input value={newAssignmentNote} onChange={e=>setNewAssignmentNote(e.target.value)} placeholder="Add any helpful context or instruction" className="mt-1 h-11 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white"/></label>
            <div className="md:col-span-2"><Button type="button" onClick={()=>void createAssignment()} disabled={creatingAssignment||!selectedMemberId||!newAssignedTo}>{creatingAssignment?"Assigning…":"Assign follow-up"}</Button></div>
          </div>
        </Card>
        <Card className="mb-5">
          <h2 className="mb-3 font-semibold">Worker performance</h2>
          <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="text-xs text-slate-500"><tr><th className="py-2">Worker</th><th>Open</th><th>Overdue</th><th>Completed</th><th>Calls</th><th>Last call</th></tr></thead><tbody className="divide-y divide-white/10">{(workers.data??[]).map(w=><tr key={w.user_id}><td className="py-3"><div className="font-medium">{w.full_name}</div><div className="text-xs text-slate-500">{w.email}</div></td><td>{w.open_assignments}</td><td className="text-amber-300">{w.overdue_assignments}</td><td>{w.completed_assignments}</td><td>{w.call_attempts}</td><td className="text-xs text-slate-400">{w.last_call_at?new Date(w.last_call_at).toLocaleString():"—"}</td></tr>)}</tbody></table></div>
        </Card>
        <Card className="mb-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Follow-up assignments</h2><div className="flex gap-1 rounded-lg bg-white/5 p-1"><button type="button" onClick={()=>setView("open")} className={`rounded-md px-3 py-1.5 text-xs ${view==="open"?"bg-white/15 text-white":"text-slate-400"}`}>Open</button><button type="button" onClick={()=>setView("completed")} className={`rounded-md px-3 py-1.5 text-xs ${view==="completed"?"bg-white/15 text-white":"text-slate-400"}`}>Completed</button></div></div>
          {(assignments.data??[]).length===0?<p className="py-5 text-center text-sm text-slate-500">No assignments in this view.</p>:<div className="space-y-2">{(assignments.data??[]).map(a=><details key={a.assignment_id} className="rounded-xl border border-white/10 bg-white/[0.02] p-3"><summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2"><span><span className="font-medium">{a.member_name}</span><span className="ml-2 text-xs text-slate-500">Assigned to {a.worker_name}</span></span><span className="text-xs text-slate-400">{a.due_date? `Due ${a.due_date}`:a.status}</span></summary><div className="mt-3 grid gap-2 border-t border-white/10 pt-3 text-xs text-slate-400 sm:grid-cols-2"><p>Phone: {a.phone_primary||"Not recorded"}</p><p>Assigned by: {a.assigned_by_name}</p><p>Stage: {a.membership_stage}</p><p>Last call: {a.last_call_at?new Date(a.last_call_at).toLocaleString():"No call logged"}</p><p>Last outcome: {a.last_call_outcome||"—"} / {a.last_call_status||"—"}</p><p>Next follow-up: {a.next_follow_up_date||"Not scheduled"}</p>{a.notes&&<p className="sm:col-span-2">Notes: {a.notes}</p>}{a.status === "open" && <div className="sm:col-span-2 mt-2 grid gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-3 sm:grid-cols-[1fr_160px]"><label className="text-xs text-slate-400">Assign or reassign worker<select value={workerSelections[a.assignment_id] ?? a.assigned_to} onChange={e=>setWorkerSelections(current=>({...current,[a.assignment_id]:e.target.value}))} className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white"><option value="" disabled>Select worker</option>{(eligibleWorkers.data??[]).map(worker=><option key={worker.user_id} value={worker.user_id}>{worker.full_name}</option>)}</select></label><label className="text-xs text-slate-400">Due date<input type="date" value={dueDateSelections[a.assignment_id] ?? a.due_date ?? ""} onChange={e=>setDueDateSelections(current=>({...current,[a.assignment_id]:e.target.value}))} className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white"/></label><label className="text-xs text-slate-400 sm:col-span-2">Assignment note<input value={noteSelections[a.assignment_id] ?? a.notes ?? ""} onChange={e=>setNoteSelections(current=>({...current,[a.assignment_id]:e.target.value}))} placeholder="Optional instruction for the worker" className="mt-1 h-10 w-full rounded-lg border border-white/15 bg-[#0D1117] px-3 text-sm text-white"/></label><div className="sm:col-span-2"><Button type="button" size="sm" onClick={()=>void saveAssignment(a)} disabled={reassigningId===a.assignment_id || eligibleWorkers.isLoading}>{reassigningId===a.assignment_id?"Saving…":"Save assignment"}</Button></div></div>}</div></details>)}</div>}{assignmentFeedback&&<p role="status" className="mt-3 text-xs text-slate-300">{assignmentFeedback}</p>}
        </Card>
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Call reports</h2><label className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={attentionOnly} onChange={e=>setAttentionOnly(e.target.checked)}/> Needs attention only</label></div>
          {(calls.data??[]).length===0?<p className="py-5 text-center text-sm text-slate-500">No call reports found for this period.</p>:<div className="space-y-2">{(calls.data??[]).map(c=><div key={c.call_id} className="rounded-xl border border-white/10 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-medium">{c.member_name}</p><p className="text-xs text-slate-500">Called by {c.worker_name} · {new Date(c.call_date).toLocaleString()}</p></div><span className={`rounded-full px-2 py-1 text-xs ${c.needs_attention?"bg-amber-500/15 text-amber-300":"bg-emerald-500/15 text-emerald-300"}`}>{c.needs_attention?"Needs another follow-up":"Logged"}</span></div><div className="mt-2 grid gap-1 text-xs text-slate-400 sm:grid-cols-2"><p>Phone: {c.phone_primary||"Not recorded"}</p><p>Outcome: {c.outcome||"—"} · {c.status||"—"}</p><p>Next follow-up: {c.next_follow_up_date||"Not scheduled"}</p>{c.notes&&<p>Report: {c.notes}</p>}</div></div>)}</div>}
        </Card>
      </>}
    </div>
  </main>;
}
