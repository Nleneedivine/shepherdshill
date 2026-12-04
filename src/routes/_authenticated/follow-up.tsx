import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  ArrowRight,
  Clock,
  History,
  MapPin,
  Phone,
  RefreshCw,
  UserPlus,
  PhoneCall,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button, Input } from "@/components/ds";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToastContext } from "@/components/ds/Toast";
import { FollowUpCommunicationPanel } from "@/features/follow-up/FollowUpCommunicationPanel";

export const Route = createFileRoute("/_authenticated/follow-up")({
  ssr: false,
  component: FollowUpHub,
});

interface QueueRow {
  member_id: string;
  first_name: string;
  last_name: string;
  phone_primary: string | null;
  address: string | null;
  membership_stage: string | null;
  cell_group_id: string | null;
  member_created_at: string;
  last_call_date: string | null;
  no_answer_count: number;
  last_stage_change: string | null;
  last_call_outcome: string | null;
  last_call_status: string | null;
  next_follow_up_date: string | null;
  is_overdue: boolean;
}

interface HistoryEvent {
  event_type: string;
  event_at: string;
  outcome: string | null;
  status: string | null;
  notes: string | null;
  next_follow_up_date: string | null;
  old_stage: string | null;
  new_stage: string | null;
  called_by: string | null;
}

interface FollowUpAssignment {
  id: string;
  assigned_to: string;
  worker_name: string | null;
  worker_email: string | null;
  due_date: string | null;
  notes: string | null;
}

interface WorkerAssignment {
  assignment_id: string; member_id: string; first_name: string; last_name: string;
  phone_primary: string | null; address: string | null; membership_stage: string | null;
  cell_group_id: string | null; member_created_at: string; last_call_date: string | null;
  no_answer_count: number; last_stage_change: string | null; last_call_outcome: string | null;
  last_call_status: string | null; next_follow_up_date: string | null; is_overdue: boolean;
  assignment_due_date: string | null; assignment_notes: string | null; assigned_at: string;
}
interface WorkerCompletedAssignment {
  assignment_id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  membership_stage: string | null;
  completed_at: string;
}
interface WorkerCallHistory {
  call_id: string; member_id: string; first_name: string; last_name: string;
  phone_primary: string | null; membership_stage: string | null; member_created_at: string;
  call_date: string; outcome: string; status: string; notes: string | null;
  next_follow_up_date: string | null;
}

async function fetchQueuePage(
  stage: string,
  search: string,
  contactFilter: string,
  page: number,
): Promise<{ rows: QueueRow[]; total: number }> {
  const { data, error } = await supabase.rpc("get_follow_up_queue_page", {
    p_stage: stage,
    p_search: search.trim() || undefined,
    p_contact_filter: contactFilter,
    p_limit: 50,
    p_offset: page * 50,
  });
  if (error) throw error;

  const rows = (data ?? []) as Array<QueueRow & { total_count: number }>;
  return {
    rows: rows.map(({ total_count: _total, ...row }) => row),
    total: rows[0]?.total_count ?? 0,
  };
}

async function fetchStageCounts() {
  const { data, error } = await supabase.rpc("get_follow_up_stage_counts");
  if (error) throw error;
  return data?.[0] ?? {
    first_timer: 0,
    consistent_visitor: 0,
    in_foundational: 0,
    member: 0,
    total: 0,
  };
}

async function fetchMemberHistory(memberId: string): Promise<HistoryEvent[]> {
  const { data, error } = await supabase.rpc("get_follow_up_member_history", { p_member_id: memberId });
  if (error) throw error;
  return (data ?? []) as HistoryEvent[];
}

async function fetchMyAssignments(): Promise<WorkerAssignment[]> {
  const { data, error } = await supabase.rpc("get_my_follow_up_assignments" as never);
  if (error) throw error;
  return (data ?? []) as unknown as WorkerAssignment[];
}
async function fetchMyRecentlyCompletedAssignments(): Promise<WorkerCompletedAssignment[]> {
  const { data, error } = await supabase.rpc(
    "get_my_recent_completed_follow_up_assignments" as never,
    { p_days: 30, p_limit: 20 } as never,
  );
  if (error) throw error;
  return (data ?? []) as unknown as WorkerCompletedAssignment[];
}
async function fetchMyCallHistory(): Promise<WorkerCallHistory[]> {
  const { data, error } = await supabase.rpc("get_my_follow_up_call_history" as never, { p_limit: 100 } as never);
  if (error) throw error;
  return (data ?? []) as unknown as WorkerCallHistory[];
}

function daysAgo(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const diff = Date.now() - new Date(dateStr).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

function stageLabel(stage: string | null): string {
  if (!stage) return "Unknown";
  return stage
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatMonth(value: string): string {
  return new Intl.DateTimeFormat("en-NG", {
    month: "long",
    year: "numeric",
  }).format(new Date(value));
}

const selectTriggerClassName =
  "w-full mt-1 h-11 rounded-xl border border-white/15 bg-[#0D1117] px-3 text-sm text-white shadow-sm hover:bg-[#121821] focus:ring-2 focus:ring-white/20";

function FollowUpHub() {
  const isLeadershipRoute = useRouterState({ select: (state) => state.location.pathname === "/follow-up/leadership" });
  const { showToast } = useToastContext();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<string>("first_timer");
  // Follow-Up always opens in the newcomer lane. All stages is an explicit choice via the mode tabs.
  const isFirstTimerLane = stageFilter === "first_timer";
  const [contactFilter, setContactFilter] = useState<string>("all");
  const [page, setPage] = useState(0);
  const [activeMember, setActiveMember] = useState<QueueRow | null>(null);
  const [profileMember, setProfileMember] = useState<QueueRow | null>(null);
  const [historyMember, setHistoryMember] = useState<QueueRow | null>(null);
  const [stageMember, setStageMember] = useState<QueueRow | null>(null);
  const [showAddFirstTimer, setShowAddFirstTimer] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<"my_tasks" | "team_queue">("my_tasks");
  const [workerTab, setWorkerTab] = useState<"active" | "history">("active");

  const { data: queuePage, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["follow-up-queue", stageFilter, search, contactFilter, page],
    queryFn: () => fetchQueuePage(stageFilter, search, contactFilter, page),
  });

  const { data: canViewLeadership } = useQuery({
    queryKey: ["follow-up-leadership-access"],
    queryFn: async () => {
      const { data: userResult, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userResult.user) return false;
      const { data, error } = await supabase.rpc("is_follow_up_leader", { p_user_id: userResult.user.id });
      if (error) throw error;
      return Boolean(data);
    },
  });

  const { data: stageCounts } = useQuery({
    queryKey: ["follow-up-stage-counts"],
    queryFn: fetchStageCounts,
  });
  const { data: myAssignments, isLoading: myAssignmentsLoading, isFetching: myAssignmentsFetching, refetch: refetchMyAssignments } = useQuery({
    queryKey: ["my-follow-up-assignments"], queryFn: fetchMyAssignments,
  });
  const { data: myCallHistory, isLoading: myCallHistoryLoading } = useQuery({
    queryKey: ["my-follow-up-call-history"], queryFn: fetchMyCallHistory,
  });
  const { data: recentlyCompleted, isLoading: recentlyCompletedLoading, refetch: refetchRecentlyCompleted } = useQuery({
    queryKey: ["my-recently-completed-follow-up-assignments"], queryFn: fetchMyRecentlyCompletedAssignments,
  });

  const queue = queuePage?.rows ?? [];
  const total = queuePage?.total ?? 0;

  const firstTimerGroups = useMemo(() => {
    if (!isFirstTimerLane) return [];
    const groups = new Map<string, QueueRow[]>();
    for (const row of queue) {
      const key = new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
      }).format(new Date(row.member_created_at));
      const existing = groups.get(key) ?? [];
      existing.push(row);
      groups.set(key, existing);
    }
    return Array.from(groups.entries()).map(([key, rows]) => ({
      key,
      label: formatMonth(rows[0].member_created_at),
      rows,
    }));
  }, [isFirstTimerLane, queue]);


  const filtered = queue;
  const totalPages = Math.max(1, Math.ceil(total / 50));
  const currentPage = page + 1;
  const firstTimerCount = stageCounts?.first_timer ?? 0;
  const neverCalled = queue.filter((row) => !row.last_call_date).length;
  const missed = queue.filter((row) => row.no_answer_count > 0).length;
  const overdue = queue.filter((row) => row.is_overdue).length;
  const dueToday = queue.filter((row) => row.next_follow_up_date === new Date().toISOString().slice(0, 10)).length;
  const stageCountEntries = [
    ["first_timer", firstTimerCount],
    ["consistent_visitor", stageCounts?.consistent_visitor ?? 0],
    ["in_foundational", stageCounts?.in_foundational ?? 0],
    ["member", stageCounts?.member ?? 0],
  ] as const;
  const stageCountsVisible = stageCountEntries.filter(([, count]) => count > 0);
  const queueLabel = stageFilter === "first_timer" ? "First Timers" : "All Follow-Up";
  const workerRows: QueueRow[] = (myAssignments ?? []).map((a) => ({
    member_id:a.member_id, first_name:a.first_name, last_name:a.last_name, phone_primary:a.phone_primary,
    address:a.address, membership_stage:a.membership_stage, cell_group_id:a.cell_group_id,
    member_created_at:a.member_created_at, last_call_date:a.last_call_date, no_answer_count:a.no_answer_count,
    last_stage_change:a.last_stage_change, last_call_outcome:a.last_call_outcome, last_call_status:a.last_call_status,
    next_follow_up_date:a.assignment_due_date, is_overdue:a.is_overdue,
  }));
  const workerDueToday = (myAssignments ?? []).filter(a => a.assignment_due_date === new Date().toISOString().slice(0,10)).length;
  const workerOverdue = (myAssignments ?? []).filter(a => a.is_overdue).length;

  // This file is also the layout parent for /follow-up/leadership.
  // Render the nested leadership route instead of the worker dashboard on that URL.
  if (isLeadershipRoute) return <Outlet />;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: "#080c16" }}>
        <p className="text-slate-400">Loading follow-up queue...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ backgroundColor: "#080c16" }}>
        <div className="text-center max-w-sm">
          <h1 className="text-xl font-bold text-white">Access restricted</h1>
          <p className="text-sm text-slate-400 mt-2">
            {error instanceof Error && error.message.toLowerCase().includes("not authorized")
              ? "This page is only available to the Evangelism and Follow-up team and church admins."
              : "Something went wrong loading the follow-up queue."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-6 pb-24" style={{ backgroundColor: "#080c16" }}>
      <div className="max-w-3xl mx-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Follow-Up Hub</h1>
            <p className="text-sm text-slate-400 mt-1">
              Keep every first timer and member connection visible and actionable.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => void refetch()}
              disabled={isFetching}
              aria-label="Refresh follow-up queue"
            >
              <RefreshCw size={16} className={isFetching ? "animate-spin" : ""} />
            </Button>
            {canViewLeadership && <Link to="/follow-up/leadership" className="inline-flex items-center justify-center rounded-xl border border-violet-400/20 bg-violet-500/10 px-3 py-2 text-sm text-violet-200 hover:bg-violet-500/20">Leadership Dashboard</Link>}
            <Link to="/member-status-reviews" className="inline-flex items-center justify-center rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-sm text-amber-200 hover:bg-amber-500/20">Status Reviews</Link>
            <a href="/follow-up-tools" className="inline-flex items-center justify-center rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-200 hover:bg-white/10">
              <PhoneCall size={15} className="mr-2" /> Calls & Tools
            </a>
            <Button onClick={() => setShowAddFirstTimer(true)}>
              <UserPlus size={16} className="mr-2" />
              Add First Timer
            </Button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5">
          <button onClick={() => setWorkspaceView("my_tasks")} className={`rounded-xl px-3 py-2.5 text-sm font-semibold ${workspaceView === "my_tasks" ? "bg-white/10 text-white" : "text-slate-400"}`}>My Follow-Ups</button>
          <button onClick={() => setWorkspaceView("team_queue")} className={`rounded-xl px-3 py-2.5 text-sm font-semibold ${workspaceView === "team_queue" ? "bg-white/10 text-white" : "text-slate-400"}`}>Team Queue</button>
        </div>
        {workspaceView === "my_tasks" ? (
          <section className="mt-5">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="text-lg font-semibold text-white">Your assigned members</h2><p className="mt-1 text-xs text-slate-400">Open a member to call and report in one place.</p></div>
              <Button variant="secondary" onClick={() => void refetchMyAssignments()} disabled={myAssignmentsFetching} aria-label="Refresh my follow-ups"><RefreshCw size={15} className={myAssignmentsFetching ? "animate-spin" : ""}/></Button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <SummaryCard icon={<UserPlus size={15}/>} label="Assigned" value={myAssignments?.length ?? 0}/>
              <SummaryCard icon={<Clock size={15}/>} label="Due today" value={workerDueToday}/>
              <SummaryCard icon={<AlertCircle size={15}/>} label="Overdue" value={workerOverdue}/>
            </div>
            <div className="mt-4 flex gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-1">
              <button onClick={() => setWorkerTab("active")} className={`flex-1 rounded-lg px-3 py-2 text-sm ${workerTab === "active" ? "bg-white/10 text-white" : "text-slate-400"}`}>Active Follow-Ups <span className="ml-1 text-xs">{myAssignments?.length ?? 0}</span></button>
              <button onClick={() => setWorkerTab("history")} className={`flex-1 rounded-lg px-3 py-2 text-sm ${workerTab === "history" ? "bg-white/10 text-white" : "text-slate-400"}`}>Call History</button>
            </div>
            {workerTab === "active" ? (
              myAssignmentsLoading || recentlyCompletedLoading ? <p className="py-12 text-center text-sm text-slate-400">Loading your assignments...</p> : (
                <div className="mt-4 space-y-6">
                  {workerRows.length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.03] py-10 text-center">
                      <CheckCircle2 className="mx-auto text-emerald-400" size={24}/>
                      <p className="mt-3 font-medium text-white">No active assignments</p>
                      <p className="mt-1 text-xs text-slate-500">New assignments will appear here.</p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">{workerRows.map(member => {
                      const assignment = myAssignments?.find(a => a.member_id === member.member_id);
                      const needsAnotherCall = ["needs_another_call", "call_back_requested"].includes(member.last_call_status ?? "");
                      const statusLabel = member.is_overdue ? "Overdue" : needsAnotherCall ? "Call again" : "Pending";
                      const statusClass = member.is_overdue ? "bg-rose-500/15 text-rose-300" : needsAnotherCall ? "bg-amber-500/15 text-amber-200" : "bg-sky-500/15 text-sky-200";
                      return <div key={assignment?.assignment_id ?? member.member_id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <button onClick={() => setActiveMember(member)} className="min-w-0 flex-1 text-left">
                            <div className="truncate font-semibold text-white">{member.first_name} {member.last_name}</div>
                            <div className="mt-0.5 text-xs text-violet-300">{stageLabel(member.membership_stage)}</div>
                          </button>
                          <span className={"shrink-0 rounded-full px-2.5 py-1 text-[11px] " + statusClass}>{statusLabel}</span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-3">
                          <div className="min-w-0 text-xs text-slate-400">
                            {member.phone_primary ?? "No phone number"}
                            <span className="block mt-1 text-slate-500">{member.last_call_status ? `Last attempt: ${stageLabel(member.last_call_status)}` : "No call report yet"}</span>
                            {member.next_follow_up_date && <span className="block mt-1 text-slate-500">Due: {formatDate(member.next_follow_up_date)}</span>}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {member.phone_primary && <a href={"tel:" + member.phone_primary} aria-label={"Call " + member.first_name + " " + member.last_name} className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-500/10 text-emerald-300"><Phone size={17}/></a>}
                            <Button onClick={() => setActiveMember(member)}>Open report</Button>
                          </div>
                        </div>
                        {assignment?.assignment_notes && <p className="mt-2 border-t border-white/5 pt-2 text-xs text-slate-400">{assignment.assignment_notes}</p>}
                      </div>;
                    })}</div>
                  )}
                  <div className="border-t border-white/10 pt-4">
                    <div className="flex items-center justify-between gap-3">
                      <div><h3 className="text-sm font-semibold text-white">Recently completed</h3><p className="mt-1 text-xs text-slate-500">Your assignments completed in the last 30 days.</p></div>
                      <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300">{recentlyCompleted?.length ?? 0}</span>
                    </div>
                    {!recentlyCompleted?.length ? (
                      <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-4 text-xs text-slate-500">No recently completed assignments.</p>
                    ) : (
                      <div className="mt-3 space-y-2">{recentlyCompleted.map(item => (
                        <div key={item.assignment_id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.025] px-3 py-3">
                          <div className="min-w-0"><div className="truncate text-sm font-medium text-slate-200">{item.first_name} {item.last_name}</div><div className="mt-0.5 text-xs text-slate-500">{stageLabel(item.membership_stage)} · Completed {formatDateTime(item.completed_at)}</div></div>
                          <span className="shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] text-emerald-300">Completed</span>
                        </div>
                      ))}</div>
                    )}
                    <button onClick={() => void refetchRecentlyCompleted()} className="mt-2 text-xs text-slate-500 hover:text-slate-300">Refresh completed list</button>
                  </div>
                </div>
              )
            ) : (
              myCallHistoryLoading ? <p className="py-12 text-center text-sm text-slate-400">Loading call history...</p> :
              !myCallHistory?.length ? <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] py-12 text-center"><History className="mx-auto text-slate-500" size={24}/><p className="mt-3 font-medium text-white">No submitted call reports yet</p></div> :
              <div className="mt-4 space-y-2.5">{myCallHistory.map(call => <div key={call.call_id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="truncate font-semibold text-white">{call.first_name} {call.last_name}</div><div className="mt-0.5 text-xs text-slate-400">{formatDateTime(call.call_date)} · {stageLabel(call.membership_stage)}</div></div><span className={`shrink-0 rounded-full px-2 py-1 text-[11px] ${call.outcome === "reached" ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-200"}`}>{call.outcome === "reached" ? "Conversation" : "Attempt"}</span></div>
                <div className="mt-2 text-xs text-slate-300">{stageLabel(call.status)}</div>{call.notes && <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-slate-400">{call.notes}</p>}{call.next_follow_up_date && <p className="mt-2 text-xs text-slate-500">Next attempt: {formatDate(call.next_follow_up_date)}</p>}
              </div>)}</div>
            )}
          </section>
        ) : (<>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3 mt-5">
          <SummaryCard icon={<UserPlus size={16} />} label="First timers" value={firstTimerCount} />
          <SummaryCard icon={<BarChart3 size={16} />} label={queueLabel} value={total} />
          <SummaryCard icon={<Clock size={16} />} label="Never called" value={neverCalled} />
          <SummaryCard icon={<AlertCircle size={16} />} label="Missed calls" value={missed} />
          <SummaryCard icon={<Clock size={16} />} label="Due today" value={dueToday} />
          <SummaryCard icon={<AlertCircle size={16} />} label="Overdue" value={overdue} />
        </div>

        <div className="mt-4 flex gap-2">
          <button
            onClick={() => { setStageFilter("first_timer"); setPage(0); }}
            className={`rounded-xl border px-4 py-2 text-sm font-medium ${stageFilter === "first_timer" ? "border-white/25 bg-white/10 text-white" : "border-white/10 bg-white/[0.03] text-slate-400"}`}
          >
            First Timers {firstTimerCount > 0 && <span className="ml-1 text-white">{firstTimerCount}</span>}
          </button>
          <button
            onClick={() => { setStageFilter("all"); setPage(0); }}
            className={`rounded-xl border px-4 py-2 text-sm font-medium ${stageFilter === "all" ? "border-white/25 bg-white/10 text-white" : "border-white/10 bg-white/[0.03] text-slate-400"}`}
          >
            All Follow-Up
          </button>
        </div>

        {stageCountsVisible.length > 0 && stageFilter === "all" && (
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-center gap-2">
              <BarChart3 size={15} className="text-slate-400" />
              <h2 className="text-sm font-semibold text-white">Queue by stage</h2>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {stageCountsVisible.map(([stage, count]) => (
                <button
                  key={stage}
                  onClick={() => { setStageFilter(stage); setPage(0); }}
                  className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                >
                  {stageLabel(stage)} <span className="text-white font-semibold">{count}</span>
                </button>
              ))}
              {(stageFilter !== "all" || contactFilter !== "all" || search) && (
                <button
                  onClick={() => {
                    setStageFilter("first_timer");
                    setContactFilter("all");
                    setSearch("");
                    setPage(0);
                  }}
                  className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  Clear filter
                </button>
              )}
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-col sm:flex-row gap-2">
          <Input
            type="text"
            placeholder="Search name or phone..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            className="flex-1"
          />
          <Select value={contactFilter} onValueChange={(value) => { setContactFilter(value); setPage(0); }}>
            <SelectTrigger className={selectTriggerClassName}>
              <SelectValue placeholder="All contact states" />
            </SelectTrigger>
            <SelectContent className="border-white/15 bg-[#0D1117] text-white shadow-xl">
              <SelectItem value="all" className="text-white focus:bg-white/10 focus:text-white">All contact states</SelectItem>
              <SelectItem value="never_called" className="text-white focus:bg-white/10 focus:text-white">Never called</SelectItem>
              <SelectItem value="missed" className="text-white focus:bg-white/10 focus:text-white">Has missed calls</SelectItem>
              <SelectItem value="due_today" className="text-white focus:bg-white/10 focus:text-white">Due today</SelectItem>
              <SelectItem value="overdue" className="text-white focus:bg-white/10 focus:text-white">Overdue</SelectItem>
            </SelectContent>
          </Select>
          {isFirstTimerLane ? (
            <div className="flex-1 h-11 rounded-xl border border-violet-400/20 bg-violet-500/10 px-3 flex items-center text-sm text-violet-200">
              First Timers only
            </div>
          ) : (
            <Select value={stageFilter} onValueChange={(value) => { setStageFilter(value); setPage(0); }}>
              <SelectTrigger className={selectTriggerClassName}>
                <SelectValue placeholder="All stages" />
              </SelectTrigger>
              <SelectContent className="border-white/15 bg-[#0D1117] text-white shadow-xl">
                <SelectItem value="all" className="text-white focus:bg-white/10 focus:text-white">
                  All stages
                </SelectItem>
                {stageCountEntries.map(([s, count]) => (
                  <SelectItem key={s} value={s} disabled={count === 0} className="text-white focus:bg-white/10 focus:text-white">
                    {stageLabel(s)} ({count.toLocaleString()})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="mt-5 space-y-3">
          {filtered.length > 0 && totalPages > 1 && (
          <div className="mt-5 flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <Button
              variant="secondary"
              disabled={page === 0 || isFetching}
              onClick={() => setPage((value) => Math.max(0, value - 1))}
            >
              Previous
            </Button>
            <span className="text-xs text-slate-500">
              Page {currentPage} of {totalPages} · {total.toLocaleString()} records
            </span>
            <Button
              variant="secondary"
              disabled={page >= totalPages - 1 || isFetching}
              onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))}
            >
              Next
            </Button>
          </div>
        )}

        {filtered.length === 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] py-12 text-center">
              <CheckCircle2 className="mx-auto text-emerald-400" size={24} />
              <p className="text-white font-medium mt-3">No one matches this filter</p>
              <p className="text-xs text-slate-500 mt-1">Try another search or clear the filters.</p>
            </div>
          )}

          {(isFirstTimerLane
            ? firstTimerGroups.flatMap((group) => [
                { kind: "month" as const, key: `month-${group.key}`, label: group.label },
                ...group.rows.map((row) => ({ kind: "row" as const, row, key: row.member_id })),
              ])
            : filtered.map((row) => ({ kind: "row" as const, row, key: row.member_id }))
          ).map((item) => {
            if (item.kind === "month") {
              return (
                <div key={item.key} className="flex items-center gap-3 pt-2 pb-1">
                  <div className="h-px flex-1 bg-white/10" />
                  <div className="text-xs font-semibold uppercase tracking-[0.16em] text-violet-300/80">
                    {item.label}
                  </div>
                  <div className="h-px flex-1 bg-white/10" />
                </div>
              );
            }

            const row = item.row;
            const lastStageDays = daysAgo(row.last_stage_change);
            const lastCallDays = daysAgo(row.last_call_date);

            return (
              <div
                key={item.key}
                className="w-full text-left bg-white/5 border border-white/10 rounded-2xl p-4 hover:bg-white/[0.07] transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    onClick={() => setProfileMember(row)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="font-semibold text-white truncate">
                      {row.first_name} {row.last_name}
                    </div>
                    <div className="text-xs text-violet-400 mt-0.5">{stageLabel(row.membership_stage)}</div>
                  </button>
                  <div className="flex items-center gap-2">
                    {row.no_answer_count > 0 && (
                      <span className="text-xs bg-rose-500/20 text-rose-300 px-2 py-1 rounded-full whitespace-nowrap">
                        {row.no_answer_count} missed
                      </span>
                    )}
                    {row.is_overdue && (
                      <span className="text-xs bg-amber-500/20 text-amber-300 px-2 py-1 rounded-full whitespace-nowrap">
                        Overdue
                      </span>
                    )}
                    {row.next_follow_up_date && !row.is_overdue && (
                      <span className="text-xs bg-sky-500/15 text-sky-300 px-2 py-1 rounded-full whitespace-nowrap">
                        Due {formatDate(row.next_follow_up_date)}
                      </span>
                    )}
                    <button
                      onClick={() => setStageMember(row)}
                      aria-label={`Change stage for ${row.first_name} ${row.last_name}`}
                      className="h-9 w-9 rounded-xl border border-white/10 bg-white/5 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"
                    >
                      <ArrowRight size={16} />
                    </button>
                    <button
                      onClick={() => setHistoryMember(row)}
                      aria-label={`View history for ${row.first_name} ${row.last_name}`}
                      className="h-9 w-9 rounded-xl border border-white/10 bg-white/5 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"
                    >
                      <History size={16} />
                    </button>
                  </div>
                </div>

                {row.last_call_outcome && (
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-slate-400">
                    <span>
                      Last outcome: <span className="text-slate-200">{stageLabel(row.last_call_outcome)}</span>
                    </span>
                    {row.last_call_status && (
                      <span className="text-slate-500">· {stageLabel(row.last_call_status)}</span>
                    )}
                  </div>
                )}

                {row.phone_primary && (
                  <a
                    href={`tel:${row.phone_primary}`}
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-1.5 text-sm text-slate-300 mt-2 hover:text-white"
                  >
                    <Phone size={13} /> {row.phone_primary}
                  </a>
                )}
                {row.address && (
                  <div className="flex items-start gap-1.5 text-xs text-slate-400 mt-1">
                    <MapPin size={13} className="mt-0.5 shrink-0" /> {row.address}
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 mt-3">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <Clock size={12} />
                    {row.next_follow_up_date
                      ? row.is_overdue
                        ? `Follow-up overdue — ${formatDate(row.next_follow_up_date)}`
                        : `Next follow-up ${formatDate(row.next_follow_up_date)}`
                      : lastCallDays !== null
                      ? `Last called ${lastCallDays}d ago`
                      : lastStageDays !== null
                      ? `Stage since ${lastStageDays}d ago — never called`
                      : "No activity yet"}
                  </div>
                  <button
                    onClick={() => setActiveMember(row)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white"
                  >
                    Log call <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        </>)}
      </div>

      {showAddFirstTimer && (
        <AddFirstTimerModal
          onClose={() => setShowAddFirstTimer(false)}
          onSaved={() => {
            setShowAddFirstTimer(false);
            void queryClient.invalidateQueries({ queryKey: ["follow-up-queue"] });
            void queryClient.invalidateQueries({ queryKey: ["follow-up-stage-counts"] });
            showToast("First timer added successfully", "success");
          }}
        />
      )}

      {profileMember && (
        <MemberProfileModal
          member={profileMember}
          onClose={() => setProfileMember(null)}
          onLogCall={() => {
            setActiveMember(profileMember);
            setProfileMember(null);
          }}
          onHistory={() => {
            setHistoryMember(profileMember);
            setProfileMember(null);
          }}
          onStage={() => {
            setStageMember(profileMember);
            setProfileMember(null);
          }}
        />
      )}

      {activeMember && (
        <CallLogModal
          member={activeMember}
          onClose={() => setActiveMember(null)}
          onHistory={() => {
            setHistoryMember(activeMember);
            setActiveMember(null);
          }}
          onSaved={() => {
            setActiveMember(null);
            void queryClient.invalidateQueries({ queryKey: ["follow-up-queue"] });
            void queryClient.invalidateQueries({ queryKey: ["my-follow-up-assignments"] });
            void queryClient.invalidateQueries({ queryKey: ["my-follow-up-call-history"] });
            showToast("Call report submitted", "success");
          }}
        />
      )}

      {stageMember && (
        <StageChangeModal
          member={stageMember}
          onClose={() => setStageMember(null)}
          onSaved={() => {
            setStageMember(null);
            void queryClient.invalidateQueries({ queryKey: ["follow-up-queue"] });
            showToast("Member stage updated", "success");
          }}
        />
      )}

      {historyMember && (
        <MemberHistoryModal
          member={historyMember}
          onClose={() => setHistoryMember(null)}
        />
      )}
    </div>
  );
}


function MemberProfileModal({
  member,
  onClose,
  onLogCall,
  onHistory,
  onStage,
}: {
  member: QueueRow;
  onClose: () => void;
  onLogCall: () => void;
  onHistory: () => void;
  onStage: () => void;
}) {
  const { showToast } = useToastContext();
  const lastCall = member.last_call_date ? formatDateTime(member.last_call_date) : "No call logged";
  const { data: workers } = useQuery({
    queryKey: ["follow-up-workers"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_follow_up_workers");
      if (error) throw error;
      return data ?? [];
    },
  });
  const [assignedTo, setAssignedTo] = useState("");
  const [assignmentDate, setAssignmentDate] = useState("");
  const [assignmentNotes, setAssignmentNotes] = useState("");
  const [assigning, setAssigning] = useState(false);
  const { data: currentAssignment, refetch: refetchAssignment } = useQuery({
    queryKey: ["follow-up-current-assignment", member.member_id],
    queryFn: async (): Promise<FollowUpAssignment | null> => {
      const { data, error } = await supabase.rpc("get_follow_up_current_assignment" as never, {
        p_member_id: member.member_id,
      } as never);
      if (error) throw error;
      const rows = (data ?? []) as unknown as FollowUpAssignment[];
      return rows[0] ?? null;
    },
  });

  const handleAssign = async () => {
    if (!assignedTo) return;
    setAssigning(true);
    try {
      const { error } = await supabase.rpc("assign_follow_up", {
        p_member_id: member.member_id,
        p_assigned_to: assignedTo,
        p_due_date: assignmentDate || new Date().toISOString().slice(0, 10),
        p_notes: assignmentNotes.trim() || undefined,
      });
      if (error) throw error;
      setAssignedTo("");
      setAssignmentDate("");
      setAssignmentNotes("");
      await refetchAssignment();
      showToast("Follow-up assigned successfully", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not assign follow-up", "error");
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-end sm:items-center justify-center z-50 p-4">
      <div className="bg-[#0D1117] border border-white/10 rounded-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wider">Member profile</p>
            <h2 className="text-xl font-bold text-white mt-1">{member.first_name} {member.last_name}</h2>
            <p className="text-xs text-violet-400 mt-1">{stageLabel(member.membership_stage)}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <ProfileStat label="Last call" value={lastCall} />
          <ProfileStat label="Missed calls" value={String(member.no_answer_count)} />
          <ProfileStat label="Next follow-up" value={member.next_follow_up_date ? formatDate(member.next_follow_up_date) : "Not scheduled"} />
          <ProfileStat label="Joined queue" value={formatDate(member.member_created_at)} />
        </div>

        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500">Contact</div>
          <div className="mt-3 space-y-2">
            {member.phone_primary ? (
              <a href={`tel:${member.phone_primary}`} className="flex items-center gap-2 text-sm text-slate-200 hover:text-white">
                <Phone size={14} /> {member.phone_primary}
              </a>
            ) : (
              <p className="text-sm text-slate-500">No phone number recorded.</p>
            )}
            {member.address ? (
              <div className="flex items-start gap-2 text-sm text-slate-300"><MapPin size={14} className="mt-0.5 shrink-0" /> {member.address}</div>
            ) : (
              <p className="text-sm text-slate-500">No address recorded.</p>
            )}
          </div>
        </div>

        <FollowUpCommunicationPanel memberId={member.member_id} phone={member.phone_primary} />

        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-xs uppercase tracking-wider text-slate-500">Follow-up assignment</div>
          {currentAssignment ? (
            <div className="mt-3 rounded-xl border border-emerald-400/15 bg-emerald-500/5 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-white">Assigned to {currentAssignment.worker_name || currentAssignment.worker_email}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    {currentAssignment.due_date ? `Due ${formatDate(currentAssignment.due_date)}` : "No due date"}
                  </div>
                  {currentAssignment.notes && (
                    <p className="text-xs text-slate-400 mt-2">{currentAssignment.notes}</p>
                  )}
                </div>
                <div className="max-w-[150px] text-right text-xs leading-5 text-amber-200/80">
                  This task stays open until a conversation is recorded.
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No open assignment. Assign the next action below.</p>
          )}
          <div className="mt-3 space-y-3">
            <Select value={assignedTo} onValueChange={setAssignedTo}>
              <SelectTrigger className={selectTriggerClassName}>
                <SelectValue placeholder="Choose a follow-up worker" />
              </SelectTrigger>
              <SelectContent className="border-white/15 bg-[#0D1117] text-white shadow-xl">
                {(workers ?? []).map((worker) => (
                  <SelectItem key={worker.user_id} value={worker.user_id} className="text-white focus:bg-white/10 focus:text-white">
                    {worker.full_name || worker.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input label="Assignment due date (optional)" type="date" value={assignmentDate} onChange={(e) => setAssignmentDate(e.target.value)} />
            <Input label="Assignment note (optional)" value={assignmentNotes} onChange={(e) => setAssignmentNotes(e.target.value)} placeholder="e.g. Call after Sunday service" />
            <Button className="w-full" loading={assigning} disabled={!assignedTo} onClick={handleAssign}>
              Assign follow-up
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mt-5">
          <Button onClick={onLogCall}><Phone size={15} className="mr-2" /> Log call</Button>
          <Button variant="secondary" onClick={onHistory}><History size={15} className="mr-2" /> History</Button>
          <Button variant="secondary" onClick={onStage}><ArrowRight size={15} className="mr-2" /> Change stage</Button>
        </div>

        <div className="mt-3">
          <Button variant="secondary" className="w-full" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}

function ProfileStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <div className="text-[11px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-sm text-white mt-1 leading-5">{value}</div>
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
      <div className="flex items-center gap-2 text-slate-400">{icon}<span className="text-xs">{label}</span></div>
      <div className="text-xl sm:text-2xl font-bold text-white mt-2">{value}</div>
    </div>
  );
}

function AddFirstTimerModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const { showToast } = useToastContext();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!firstName.trim() || !lastName.trim()) {
      showToast("First name and last name are required", "error");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("add_first_timer", {
        p_first_name: firstName.trim(),
        p_last_name: lastName.trim(),
        p_phone: phone.trim() || undefined,
        p_address: address.trim() || undefined,
      });
      if (error) throw error;
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not add first timer", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-end sm:items-center justify-center z-50 p-4">
      <div className="bg-[#0D1117] border border-white/10 rounded-2xl w-full max-w-md p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Add First Timer</h2>
            <p className="text-xs text-slate-500 mt-1">The person will be active immediately.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input label="First name" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoFocus />
            <Input label="Last name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <Input label="Phone (optional)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input label="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} />
          <div className="flex gap-2 pt-1">
            <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button className="flex-1" loading={saving} onClick={handleSave}>Add First Timer</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CallLogModal({
  member,
  onClose,
  onHistory,
  onSaved,
}: {
  member: QueueRow;
  onClose: () => void;
  onHistory: () => void;
  onSaved: () => void;
}) {
  const { showToast } = useToastContext();
  const [outcome, setOutcome] = useState("no_answer");
  const [status, setStatus] = useState("ringing_no_answer");
  const [notes, setNotes] = useState("");
  const [nextFollowUp, setNextFollowUp] = useState("");
  const [statusChangeReason, setStatusChangeReason] = useState("none");
  const [statusChangeDetails, setStatusChangeDetails] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const hasConversation = outcome === "reached";
    if (hasConversation && statusChangeReason !== "none" && !statusChangeDetails.trim()) {
      showToast("Please record what the person communicated about leaving or relocating", "error");
      return;
    }
    if (hasConversation && !notes.trim()) {
      showToast("Please record the person's response before completing this task", "error");
      return;
    }
    if (!hasConversation && !nextFollowUp) {
      showToast("Please set a date for the next call attempt", "error");
      return;
    }
    if (hasConversation && status === "needs_another_call" && !nextFollowUp) {
      showToast("Please schedule the next call requested during the conversation", "error");
      return;
    }

    setSaving(true);
    let saveStep = "saving the call log";
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const calledBy = userData.user?.id;
      if (!calledBy) throw new Error("You must be signed in to log a call");

      const { error: callError } = await supabase.from("follow_up_calls").insert({
        member_id: member.member_id,
        called_by: calledBy,
        outcome,
        status,
        notes: notes.trim() || null,
        next_follow_up_date: nextFollowUp || null,
      });
      if (callError) throw callError;

      if (hasConversation && statusChangeReason !== "none") {
        saveStep = "submitting the membership-status review report";
        const { error: statusChangeError } = await supabase.rpc("submit_member_status_change_request" as never, {
          p_member_id: member.member_id,
          p_reason: statusChangeReason,
          p_details: statusChangeDetails.trim(),
        } as never);
        if (statusChangeError) throw statusChangeError;
      }

      // Keep unsuccessful attempts assigned and move the due date forward.
      // A recorded conversation completes this attempt; if another call was
      // requested, create a fresh assignment for the same worker.
      saveStep = "updating the follow-up assignment";
      const { data: assignment, error: assignmentError } = await supabase.rpc("get_follow_up_current_assignment" as never, {
        p_member_id: member.member_id,
      } as never);
      if (assignmentError) throw assignmentError;
      const openAssignment = ((assignment ?? []) as unknown as FollowUpAssignment[])[0];

      if (openAssignment && !hasConversation) {
        saveStep = "scheduling the next call attempt";
        const { error: rescheduleError } = await supabase.rpc("assign_follow_up", {
          p_member_id: member.member_id,
          p_assigned_to: openAssignment.assigned_to,
          p_due_date: nextFollowUp,
          p_notes: `Retry required: ${status.replaceAll("_", " ")}`,
        });
        if (rescheduleError) throw rescheduleError;
      } else if (openAssignment && hasConversation) {
        saveStep = "completing the current follow-up assignment";
        const { error: completionError } = await supabase.rpc("complete_follow_up_assignment", {
          p_assignment_id: openAssignment.id,
        });
        if (completionError) throw completionError;

        if (status === "needs_another_call" && nextFollowUp) {
          saveStep = "creating the requested next-call assignment";
          const { error: nextAssignmentError } = await supabase.rpc("assign_follow_up", {
            p_member_id: member.member_id,
            p_assigned_to: openAssignment.assigned_to,
            p_due_date: nextFollowUp,
            p_notes: "Another call was requested during the conversation",
          });
          if (nextAssignmentError) throw nextAssignmentError;
        }
      }

      onSaved();
    } catch (err) {
      const dbError = err as { message?: string; details?: string; hint?: string; code?: string };
      const message = [
        dbError?.message || (err instanceof Error ? err.message : "Unknown error"),
        dbError?.details,
        dbError?.hint,
        dbError?.code ? `Code: ${dbError.code}` : null,
      ].filter(Boolean).join(" · ");
      showToast(`Failed while ${saveStep}: ${message}`, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-end sm:items-center justify-center z-50 p-4">
      <div className="bg-[#0D1117] border border-white/10 rounded-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">
              Log call — {member.first_name} {member.last_name}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {stageLabel(member.membership_stage)} · {outcome === "reached" ? "A response is required to complete the task" : "This attempt will remain open until contact is made"}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex items-center justify-between gap-3"><div className="min-w-0"><div className="text-sm font-medium text-white">{member.first_name} {member.last_name}</div><div className="mt-0.5 text-xs text-slate-400">{member.phone_primary || "No phone number"} · {stageLabel(member.membership_stage)}</div></div>{member.phone_primary && <a href={`tel:${member.phone_primary}`} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-emerald-500/15 px-3 text-sm font-medium text-emerald-300"><Phone size={15}/> Call</a>}</div>
          {member.address && <div className="mt-2 text-xs text-slate-500">{member.address}</div>}
          {member.last_call_status && <div className="mt-2 text-xs text-slate-400">Previous attempt: {stageLabel(member.last_call_status)}</div>}
        </div>
        <div className="mt-5 space-y-4">
          <div>
            <label className="text-xs font-medium text-slate-400">Outcome</label>
            <Select value={outcome} onValueChange={(value) => {
              setOutcome(value);
              setStatus(value === "reached" ? "staying" : "ringing_no_answer");
            }}>
              <SelectTrigger className={selectTriggerClassName}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-white/15 bg-[#0D1117] text-white shadow-xl">
                <SelectItem value="reached" className="text-white focus:bg-white/10 focus:text-white">Reached — conversation held</SelectItem>
                <SelectItem value="no_answer" className="text-white focus:bg-white/10 focus:text-white">No response / unsuccessful attempt</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-400">Status</label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className={selectTriggerClassName}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-white/15 bg-[#0D1117] text-white shadow-xl">
                {outcome === "reached" ? (
                  <>
                    <SelectItem value="staying" className="text-white focus:bg-white/10 focus:text-white">Staying / interested</SelectItem>
                    <SelectItem value="needs_another_call" className="text-white focus:bg-white/10 focus:text-white">Requested another call</SelectItem>
                    <SelectItem value="not_interested" className="text-white focus:bg-white/10 focus:text-white">Not interested</SelectItem>
                    <SelectItem value="moved_away" className="text-white focus:bg-white/10 focus:text-white">Moved away</SelectItem>
                    <SelectItem value="prayer_request_raised" className="text-white focus:bg-white/10 focus:text-white">Prayer request raised</SelectItem>
                  </>
                ) : (
                  <>
                    <SelectItem value="unreachable" className="text-white focus:bg-white/10 focus:text-white">Unreachable</SelectItem>
                    <SelectItem value="not_connecting" className="text-white focus:bg-white/10 focus:text-white">Number not connecting</SelectItem>
                    <SelectItem value="ringing_no_answer" className="text-white focus:bg-white/10 focus:text-white">Ringing, no answer</SelectItem>
                    <SelectItem value="busy" className="text-white focus:bg-white/10 focus:text-white">Busy</SelectItem>
                    <SelectItem value="rejected" className="text-white focus:bg-white/10 focus:text-white">Call rejected</SelectItem>
                    <SelectItem value="voicemail" className="text-white focus:bg-white/10 focus:text-white">Voicemail</SelectItem>
                    <SelectItem value="wrong_number" className="text-white focus:bg-white/10 focus:text-white">Wrong number</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-400">
              {outcome === "reached" ? "Person's response *" : "Attempt notes (optional)"}
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="w-full mt-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white resize-none"
              placeholder={outcome === "reached" ? "Record what the person said. This is required to complete the task..." : "Optional notes about this call attempt..."}
            />
          </div>

          {outcome === "reached" && (
            <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] p-3 space-y-3">
              <div>
                <p className="text-sm font-medium text-amber-100">Did the person communicate that they are leaving or relocating?</p>
                <p className="mt-1 text-xs text-slate-400">This only submits a report for review. It does not change their membership status.</p>
              </div>
              <Select value={statusChangeReason} onValueChange={setStatusChangeReason}>
                <SelectTrigger className={selectTriggerClassName}><SelectValue placeholder="No status change reported" /></SelectTrigger>
                <SelectContent className="border-white/15 bg-[#0D1117] text-white shadow-xl">
                  <SelectItem value="none" className="text-white focus:bg-white/10 focus:text-white">No — no status change reported</SelectItem>
                  <SelectItem value="relocation" className="text-white focus:bg-white/10 focus:text-white">Relocated to another town or country</SelectItem>
                  <SelectItem value="voluntary_departure" className="text-white focus:bg-white/10 focus:text-white">Voluntarily leaving the church</SelectItem>
                  <SelectItem value="transfer_to_another_church" className="text-white focus:bg-white/10 focus:text-white">Joining another church</SelectItem>
                </SelectContent>
              </Select>
              {statusChangeReason !== "none" && <div>
                <label className="text-xs font-medium text-slate-400">What did the person communicate? *</label>
                <textarea value={statusChangeDetails} onChange={e=>setStatusChangeDetails(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white" placeholder="Record the person's explanation in their own words where possible."/>
              </div>}
            </div>
          )}
          <Input
            label={outcome === "reached" && status !== "needs_another_call" ? "Next follow-up date (optional)" : "Next call attempt date *"}
            type="date"
            value={nextFollowUp}
            onChange={(e) => setNextFollowUp(e.target.value)}
          />

          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={onHistory}>
              <History size={15} className="mr-2" /> View history
            </Button>
            <Button className="flex-1" loading={saving} onClick={handleSave}>
              Save call
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}


function StageChangeModal({
  member,
  onClose,
  onSaved,
}: {
  member: QueueRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { showToast } = useToastContext();
  const [stage, setStage] = useState(member.membership_stage ?? "first_timer");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc("update_follow_up_stage", {
        p_member_id: member.member_id,
        p_new_stage: stage,
      });
      if (error) throw error;
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update stage", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-end sm:items-center justify-center z-50 p-4">
      <div className="bg-[#0D1117] border border-white/10 rounded-2xl w-full max-w-md p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wider">Member stage</p>
            <h2 className="text-lg font-bold text-white mt-1">{member.first_name} {member.last_name}</h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>
        <div className="mt-5">
          <label className="text-xs font-medium text-slate-400">Move to</label>
          <Select value={stage} onValueChange={setStage}>
            <SelectTrigger className={selectTriggerClassName}><SelectValue /></SelectTrigger>
            <SelectContent className="border-white/15 bg-[#0D1117] text-white shadow-xl">
              <SelectItem value="first_timer" className="text-white focus:bg-white/10 focus:text-white">First Timer</SelectItem>
              <SelectItem value="consistent_visitor" className="text-white focus:bg-white/10 focus:text-white">Consistent Visitor</SelectItem>
              <SelectItem value="in_foundational" className="text-white focus:bg-white/10 focus:text-white">In Foundation</SelectItem>
              <SelectItem value="member" className="text-white focus:bg-white/10 focus:text-white">Member</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2 mt-5">
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button className="flex-1" loading={saving} onClick={handleSave}>Update stage</Button>
        </div>
      </div>
    </div>
  );
}

function MemberHistoryModal({
  member,
  onClose,
}: {
  member: QueueRow;
  onClose: () => void;
}) {
  const { data: events, isLoading, isError } = useQuery({
    queryKey: ["follow-up-member-history", member.member_id],
    queryFn: () => fetchMemberHistory(member.member_id),
  });

  return (
    <div className="fixed inset-0 bg-black/70 flex items-end sm:items-center justify-center z-50 p-4">
      <div className="bg-[#0D1117] border border-white/10 rounded-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500 uppercase tracking-wider">Member history</p>
            <h2 className="text-lg font-bold text-white mt-1">
              {member.first_name} {member.last_name}
            </h2>
            <p className="text-xs text-violet-400 mt-1">{stageLabel(member.membership_stage)}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        {isLoading && <p className="text-sm text-slate-400 py-10 text-center">Loading history...</p>}
        {isError && (
          <div className="py-10 text-center">
            <AlertCircle className="mx-auto text-rose-400" size={22} />
            <p className="text-sm text-slate-300 mt-3">Could not load this member's history.</p>
          </div>
        )}

        {!isLoading && !isError && events?.length === 0 && (
          <div className="py-10 text-center">
            <History className="mx-auto text-slate-500" size={22} />
            <p className="text-sm text-slate-300 mt-3">No history yet.</p>
            <p className="text-xs text-slate-500 mt-1">The first call or stage change will appear here.</p>
          </div>
        )}

        {!isLoading && !isError && events && events.length > 0 && (
          <div className="mt-5 space-y-3">
            {events.map((event, index) => (
              <div key={`${event.event_type}-${event.event_at}-${index}`} className="relative pl-7">
                <div className="absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full bg-slate-500 ring-4 ring-[#0D1117]" />
                {index < events.length - 1 && (
                  <div className="absolute left-[4px] top-4 bottom-[-14px] w-px bg-white/10" />
                )}

                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-white">
                        {event.event_type === "call" ? "Follow-up call" : "Stage changed"}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">{formatDateTime(event.event_at)}</div>
                    </div>
                    {event.outcome && (
                      <span className="text-[11px] rounded-full border border-white/10 bg-white/5 px-2 py-1 text-slate-300">
                        {stageLabel(event.outcome)}
                      </span>
                    )}
                  </div>

                  {event.event_type === "call" ? (
                    <div className="mt-3 space-y-2">
                      {event.status && (
                        <div className="text-xs text-slate-400">
                          Status: <span className="text-slate-200">{stageLabel(event.status)}</span>
                        </div>
                      )}
                      {event.notes && (
                        <p className="text-sm leading-6 text-slate-300 whitespace-pre-wrap">{event.notes}</p>
                      )}
                      {event.next_follow_up_date && (
                        <div className="text-xs text-slate-400">
                          Next follow-up: <span className="text-slate-200">{formatDate(event.next_follow_up_date)}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 text-xs text-slate-300">
                      {stageLabel(event.old_stage)} <span className="text-slate-500">→</span>{" "}
                      <span className="text-white">{stageLabel(event.new_stage)}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5">
          <Button variant="secondary" className="w-full" onClick={onClose}>Close</Button>
        </div>
      </div>
    </div>
  );
}
