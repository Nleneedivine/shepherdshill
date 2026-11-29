CREATE INDEX department_leaders_appointed_by_idx ON public.department_leaders (appointed_by);
CREATE INDEX department_leaders_deactivated_by_idx ON public.department_leaders (deactivated_by);

DROP POLICY "Admins manage department leaders" ON public.department_leaders;
DROP POLICY "Active leaders read their department appointments" ON public.department_leaders;

CREATE POLICY "Admins and active leaders read department appointments"
ON public.department_leaders
FOR SELECT
TO authenticated
USING (
  public.is_admin((select auth.uid()))
  OR public.is_active_department_leader((select auth.uid()), department_id)
  OR (user_id = (select auth.uid()) AND is_active)
);

CREATE POLICY "Admins appoint department leaders"
ON public.department_leaders
FOR INSERT
TO authenticated
WITH CHECK (public.is_admin((select auth.uid())));

CREATE POLICY "Admins update department leaders"
ON public.department_leaders
FOR UPDATE
TO authenticated
USING (public.is_admin((select auth.uid())))
WITH CHECK (public.is_admin((select auth.uid())));

CREATE POLICY "Admins remove department leaders"
ON public.department_leaders
FOR DELETE
TO authenticated
USING (public.is_admin((select auth.uid())));

CREATE OR REPLACE FUNCTION public.is_follow_up_leader(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT p_user_id IS NOT NULL AND (
    public.is_admin(p_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.department_leaders dl
      JOIN public.departments d ON d.id = dl.department_id
      WHERE dl.user_id = p_user_id
        AND dl.is_active
        AND d.is_active
        AND lower(d.name) IN ('evangelism', 'evangelism and follow-up')
    )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_follow_up_leader(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_follow_up_leader(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_follow_up_leadership_overview(p_days integer DEFAULT 30)
RETURNS TABLE (
  open_assignments bigint,
  overdue_assignments bigint,
  completed_assignments bigint,
  call_attempts bigint,
  attention_reports bigint,
  active_workers bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
BEGIN
  IF NOT public.is_follow_up_leader(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT
    (SELECT count(*)::bigint FROM public.follow_up_assignments a WHERE a.status = 'open'),
    (SELECT count(*)::bigint FROM public.follow_up_assignments a WHERE a.status = 'open' AND a.due_date < CURRENT_DATE),
    (SELECT count(*)::bigint FROM public.follow_up_assignments a WHERE a.status = 'completed' AND a.completed_at >= now() - make_interval(days => v_days)),
    (SELECT count(*)::bigint FROM public.follow_up_calls fc WHERE fc.call_date >= now() - make_interval(days => v_days)),
    (SELECT count(*)::bigint
     FROM public.follow_up_calls fc
     WHERE fc.call_date >= now() - make_interval(days => v_days)
       AND (
         fc.outcome IN ('no_answer', 'voicemail', 'wrong_number')
         OR fc.status IN ('unreachable', 'not_connecting', 'ringing_no_answer', 'busy', 'rejected', 'voicemail', 'wrong_number', 'needs_another_call', 'no_answer', 'not_reached', 'call_back_requested')
         OR (fc.next_follow_up_date IS NOT NULL AND fc.next_follow_up_date <= CURRENT_DATE)
       )),
    (SELECT count(DISTINCT a.assigned_to)::bigint FROM public.follow_up_assignments a WHERE a.status = 'open');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_follow_up_leadership_overview(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_follow_up_leadership_overview(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_follow_up_leadership_workers(p_days integer DEFAULT 30)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  open_assignments bigint,
  overdue_assignments bigint,
  completed_assignments bigint,
  call_attempts bigint,
  last_call_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
BEGIN
  IF NOT public.is_follow_up_leader(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  WITH worker_ids AS (
    SELECT ur.user_id
    FROM public.user_roles ur
    WHERE ur.role IN ('worker', 'pastoral_team', 'admin', 'super_admin')
    UNION
    SELECT a.assigned_to FROM public.follow_up_assignments a
    UNION
    SELECT fc.called_by FROM public.follow_up_calls fc
  ),
  assignment_stats AS (
    SELECT
      a.assigned_to,
      (count(*) FILTER (WHERE a.status = 'open'))::bigint AS open_count,
      (count(*) FILTER (WHERE a.status = 'open' AND a.due_date < CURRENT_DATE))::bigint AS overdue_count,
      (count(*) FILTER (WHERE a.status = 'completed' AND a.completed_at >= now() - make_interval(days => v_days)))::bigint AS completed_count
    FROM public.follow_up_assignments a
    GROUP BY a.assigned_to
  ),
  call_stats AS (
    SELECT
      fc.called_by,
      (count(*) FILTER (WHERE fc.call_date >= now() - make_interval(days => v_days)))::bigint AS call_count,
      max(fc.call_date) AS last_call
    FROM public.follow_up_calls fc
    GROUP BY fc.called_by
  )
  SELECT
    p.id,
    COALESCE(p.full_name, p.email, 'Unknown worker'),
    p.email,
    COALESCE(ast.open_count, 0),
    COALESCE(ast.overdue_count, 0),
    COALESCE(ast.completed_count, 0),
    COALESCE(cst.call_count, 0),
    cst.last_call
  FROM worker_ids w
  JOIN public.profiles p ON p.id = w.user_id
  LEFT JOIN assignment_stats ast ON ast.assigned_to = w.user_id
  LEFT JOIN call_stats cst ON cst.called_by = w.user_id
  ORDER BY COALESCE(ast.open_count, 0) DESC, COALESCE(p.full_name, p.email);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_follow_up_leadership_workers(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_follow_up_leadership_workers(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_follow_up_leadership_assignments(
  p_view text DEFAULT 'open',
  p_days integer DEFAULT 30,
  p_limit integer DEFAULT 100
)
RETURNS TABLE (
  assignment_id uuid,
  member_id uuid,
  member_name text,
  phone_primary text,
  membership_stage text,
  assigned_to uuid,
  worker_name text,
  assigned_by uuid,
  assigned_by_name text,
  due_date date,
  status text,
  notes text,
  assigned_at timestamp with time zone,
  completed_at timestamp with time zone,
  last_call_at timestamp with time zone,
  last_call_outcome text,
  last_call_status text,
  next_follow_up_date date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
BEGIN
  IF NOT public.is_follow_up_leader(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_view NOT IN ('open', 'completed') THEN
    RAISE EXCEPTION 'Invalid assignment view';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    m.id,
    trim(concat_ws(' ', m.first_name, m.last_name)),
    m.phone_primary,
    m.membership_stage,
    a.assigned_to,
    COALESCE(worker.full_name, worker.email, 'Unknown worker'),
    a.assigned_by,
    COALESCE(appointer.full_name, appointer.email, 'Unknown leader'),
    a.due_date,
    a.status,
    a.notes,
    a.created_at,
    a.completed_at,
    latest.call_date,
    latest.outcome,
    latest.status,
    latest.next_follow_up_date
  FROM public.follow_up_assignments a
  JOIN public.members m ON m.id = a.member_id
  LEFT JOIN public.profiles worker ON worker.id = a.assigned_to
  LEFT JOIN public.profiles appointer ON appointer.id = a.assigned_by
  LEFT JOIN LATERAL (
    SELECT fc.call_date, fc.outcome, fc.status, fc.next_follow_up_date
    FROM public.follow_up_calls fc
    WHERE fc.member_id = a.member_id
    ORDER BY fc.call_date DESC, fc.created_at DESC
    LIMIT 1
  ) latest ON true
  WHERE (
    (p_view = 'open' AND a.status = 'open')
    OR (p_view = 'completed' AND a.status = 'completed' AND a.completed_at >= now() - make_interval(days => v_days))
  )
  ORDER BY
    CASE WHEN p_view = 'open' AND a.due_date < CURRENT_DATE THEN 0 ELSE 1 END,
    CASE WHEN p_view = 'open' THEN a.due_date END NULLS LAST,
    a.completed_at DESC NULLS LAST,
    a.created_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_follow_up_leadership_assignments(text, integer, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_follow_up_leadership_assignments(text, integer, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_follow_up_leadership_calls(
  p_days integer DEFAULT 30,
  p_attention_only boolean DEFAULT false,
  p_limit integer DEFAULT 100
)
RETURNS TABLE (
  call_id uuid,
  member_id uuid,
  member_name text,
  phone_primary text,
  called_by uuid,
  worker_name text,
  call_date timestamp with time zone,
  outcome text,
  status text,
  notes text,
  next_follow_up_date date,
  needs_attention boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_days integer := LEAST(GREATEST(COALESCE(p_days, 30), 1), 365);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
BEGIN
  IF NOT public.is_follow_up_leader(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT
    fc.id,
    m.id,
    trim(concat_ws(' ', m.first_name, m.last_name)),
    m.phone_primary,
    fc.called_by,
    COALESCE(worker.full_name, worker.email, 'Unknown worker'),
    fc.call_date,
    fc.outcome,
    fc.status,
    fc.notes,
    fc.next_follow_up_date,
    (
      fc.outcome IN ('no_answer', 'voicemail', 'wrong_number')
      OR fc.status IN ('unreachable', 'not_connecting', 'ringing_no_answer', 'busy', 'rejected', 'voicemail', 'wrong_number', 'needs_another_call', 'no_answer', 'not_reached', 'call_back_requested')
      OR (fc.next_follow_up_date IS NOT NULL AND fc.next_follow_up_date <= CURRENT_DATE)
    )
  FROM public.follow_up_calls fc
  JOIN public.members m ON m.id = fc.member_id
  LEFT JOIN public.profiles worker ON worker.id = fc.called_by
  WHERE fc.call_date >= now() - make_interval(days => v_days)
    AND (
      NOT COALESCE(p_attention_only, false)
      OR fc.outcome IN ('no_answer', 'voicemail', 'wrong_number')
      OR fc.status IN ('unreachable', 'not_connecting', 'ringing_no_answer', 'busy', 'rejected', 'voicemail', 'wrong_number', 'needs_another_call', 'no_answer', 'not_reached', 'call_back_requested')
      OR (fc.next_follow_up_date IS NOT NULL AND fc.next_follow_up_date <= CURRENT_DATE)
    )
  ORDER BY fc.call_date DESC, fc.created_at DESC
  LIMIT v_limit;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_follow_up_leadership_calls(integer, boolean, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_follow_up_leadership_calls(integer, boolean, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_follow_up_workers()
RETURNS TABLE(user_id uuid, full_name text, email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF NOT public.is_follow_up_leader(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT DISTINCT
    p.id AS user_id,
    COALESCE(p.full_name, p.email) AS full_name,
    p.email
  FROM public.profiles p
  INNER JOIN public.user_roles ur ON ur.user_id = p.id
  WHERE ur.role IN ('worker', 'pastoral_team', 'admin', 'super_admin')
  ORDER BY COALESCE(p.full_name, p.email);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_follow_up_workers() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_follow_up_workers() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.assign_follow_up(
  p_member_id uuid,
  p_assigned_to uuid,
  p_due_date date,
  p_notes text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_assignment_id uuid;
BEGIN
  IF NOT public.is_follow_up_leader(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.members
    WHERE id = p_member_id AND membership_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Member not found or inactive';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = p_assigned_to
      AND role IN ('worker', 'pastoral_team', 'admin', 'super_admin')
  ) THEN
    RAISE EXCEPTION 'Selected user is not an eligible Follow-Up worker';
  END IF;

  UPDATE public.follow_up_assignments
  SET status = 'reassigned', completed_at = now()
  WHERE member_id = p_member_id AND status = 'open';

  INSERT INTO public.follow_up_assignments (
    member_id, assigned_to, assigned_by, due_date, status, notes
  )
  VALUES (
    p_member_id, p_assigned_to, auth.uid(), p_due_date, 'open', NULLIF(trim(p_notes), '')
  )
  RETURNING id INTO v_assignment_id;

  RETURN v_assignment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_follow_up(uuid, uuid, date, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.assign_follow_up(uuid, uuid, date, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_follow_up_assignment(p_assignment_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  UPDATE public.follow_up_assignments
  SET status = 'completed', completed_at = now()
  WHERE id = p_assignment_id
    AND status = 'open'
    AND (
      assigned_to = auth.uid()
      OR public.is_follow_up_leader(auth.uid())
    );

  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.complete_follow_up_assignment(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.complete_follow_up_assignment(uuid) TO authenticated, service_role;

DROP POLICY "Follow-up staff can manage assignments" ON public.follow_up_assignments;

CREATE POLICY "Follow-up leaders create assignments"
ON public.follow_up_assignments
FOR INSERT
TO authenticated
WITH CHECK (public.is_follow_up_leader((select auth.uid())));

CREATE POLICY "Follow-up leaders update assignments"
ON public.follow_up_assignments
FOR UPDATE
TO authenticated
USING (public.is_follow_up_leader((select auth.uid())))
WITH CHECK (public.is_follow_up_leader((select auth.uid())));

CREATE POLICY "Admins delete follow-up assignments"
ON public.follow_up_assignments
FOR DELETE
TO authenticated
USING (public.is_admin((select auth.uid())));