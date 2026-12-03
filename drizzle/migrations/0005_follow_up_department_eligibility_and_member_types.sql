-- Restrict assignment targets to active Evangelism / Follow-Up department members.
-- Existing member records remain in public.members; no duplicate directory is created.

CREATE OR REPLACE FUNCTION public.is_eligible_follow_up_worker(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.members m ON m.id = p.member_id
    JOIN public.department_members dm ON dm.member_id = m.id
    JOIN public.departments d ON d.id = dm.department_id
    WHERE p.id = p_user_id
      AND m.membership_status = 'active'
      AND d.is_active
      AND lower(trim(d.name)) IN (
        'evangelism',
        'follow-up',
        'follow up',
        'evangelism and follow-up',
        'evangelism and follow up'
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_eligible_follow_up_worker(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_eligible_follow_up_worker(uuid) TO authenticated, service_role;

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
    COALESCE(p.full_name, p.email, 'Unnamed worker') AS full_name,
    p.email
  FROM public.profiles p
  WHERE public.is_eligible_follow_up_worker(p.id)
  ORDER BY COALESCE(p.full_name, p.email, 'Unnamed worker');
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
    WHERE id = p_member_id
      AND membership_status = 'active'
      AND membership_stage IN ('first_timer', 'consistent_visitor', 'in_foundational', 'member', 'worker')
  ) THEN
    RAISE EXCEPTION 'Member not found, inactive, or not eligible for follow-up';
  END IF;

  IF NOT public.is_eligible_follow_up_worker(p_assigned_to) THEN
    RAISE EXCEPTION 'Selected user must be an active worker in Evangelism or Follow-Up';
  END IF;

  UPDATE public.follow_up_assignments
  SET status = 'reassigned', completed_at = now()
  WHERE member_id = p_member_id AND status = 'open';

  INSERT INTO public.follow_up_assignments (
    member_id, assigned_to, assigned_by, due_date, status, notes
  )
  VALUES (
    p_member_id, p_assigned_to, auth.uid(), COALESCE(p_due_date, CURRENT_DATE),
    'open', NULLIF(trim(p_notes), '')
  )
  RETURNING id INTO v_assignment_id;

  RETURN v_assignment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.assign_follow_up(uuid, uuid, date, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.assign_follow_up(uuid, uuid, date, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_follow_up_operational_queue()
RETURNS TABLE (
  member_id uuid,
  first_name text,
  last_name text,
  phone_primary text,
  address text,
  membership_stage text,
  cell_group_id uuid,
  member_created_at timestamp with time zone,
  last_call_date timestamp with time zone,
  last_call_outcome text,
  last_call_status text,
  no_answer_count bigint,
  last_stage_change timestamp with time zone,
  next_follow_up_date date,
  is_overdue boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT (
    public.has_role(v_uid, 'admin')
    OR public.has_role(v_uid, 'super_admin')
    OR public.is_in_followup_department(v_uid)
  ) THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  RETURN QUERY
  WITH latest_calls AS (
    SELECT DISTINCT ON (fc.member_id)
      fc.member_id, fc.call_date, fc.outcome, fc.status, fc.next_follow_up_date
    FROM public.follow_up_calls fc
    ORDER BY fc.member_id, fc.call_date DESC, fc.created_at DESC
  ),
  no_answers AS (
    SELECT fc.member_id, count(*)::bigint AS count
    FROM public.follow_up_calls fc
    WHERE fc.outcome = 'no_answer'
    GROUP BY fc.member_id
  ),
  latest_stage AS (
    SELECT DISTINCT ON (msh.member_id) msh.member_id, msh.changed_at
    FROM public.member_stage_history msh
    ORDER BY msh.member_id, msh.changed_at DESC
  )
  SELECT
    m.id, m.first_name, m.last_name, m.phone_primary, m.address,
    m.membership_stage, m.cell_group_id, m.created_at,
    lc.call_date, lc.outcome, lc.status, COALESCE(na.count, 0),
    ls.changed_at, lc.next_follow_up_date,
    (lc.next_follow_up_date IS NOT NULL AND lc.next_follow_up_date < CURRENT_DATE)
  FROM public.members m
  LEFT JOIN latest_calls lc ON lc.member_id = m.id
  LEFT JOIN no_answers na ON na.member_id = m.id
  LEFT JOIN latest_stage ls ON ls.member_id = m.id
  WHERE m.membership_status = 'active'
    AND m.membership_stage IN (
      'first_timer', 'consistent_visitor', 'in_foundational', 'member', 'worker'
    )
  ORDER BY
    CASE
      WHEN lc.next_follow_up_date IS NOT NULL AND lc.next_follow_up_date < CURRENT_DATE THEN 0
      WHEN lc.next_follow_up_date = CURRENT_DATE THEN 1
      WHEN lc.next_follow_up_date IS NULL AND lc.call_date IS NULL THEN 2
      ELSE 3
    END,
    COALESCE(lc.next_follow_up_date, CURRENT_DATE),
    m.created_at DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_follow_up_operational_queue() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_follow_up_operational_queue() TO authenticated, service_role;
