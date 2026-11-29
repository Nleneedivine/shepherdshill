-- Department leadership appointments and unified Evangelism / Follow-up scope.
-- Existing department and department_members rows are intentionally preserved.

CREATE TABLE IF NOT EXISTS public.department_leadership_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL,
  branch_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, slug)
);

CREATE TABLE IF NOT EXISTS public.department_leadership_group_departments (
  group_id uuid NOT NULL REFERENCES public.department_leadership_groups(id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, department_id),
  UNIQUE (department_id)
);

CREATE TABLE IF NOT EXISTS public.department_leader_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.department_leadership_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  appointed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  appointed_at timestamptz NOT NULL DEFAULT now(),
  deactivated_at timestamptz,
  deactivated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS department_leader_one_active_appointment
  ON public.department_leader_appointments(group_id, user_id)
  WHERE deactivated_at IS NULL;
CREATE INDEX IF NOT EXISTS department_leader_appointments_active_group
  ON public.department_leader_appointments(group_id) WHERE deactivated_at IS NULL;

ALTER TABLE public.department_leadership_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_leadership_group_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_leader_appointments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read department leadership groups" ON public.department_leadership_groups;
CREATE POLICY "Admins read department leadership groups"
ON public.department_leadership_groups FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin'));

DROP POLICY IF EXISTS "Admins read department leadership group departments" ON public.department_leadership_group_departments;
CREATE POLICY "Admins read department leadership group departments"
ON public.department_leadership_group_departments FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin'));

DROP POLICY IF EXISTS "Admins read department leader appointments" ON public.department_leader_appointments;
CREATE POLICY "Admins read department leader appointments"
ON public.department_leader_appointments FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin'));

GRANT SELECT ON public.department_leadership_groups,
  public.department_leadership_group_departments,
  public.department_leader_appointments TO authenticated;

-- Seed one leadership group per existing department. The two existing Evangelism
-- records deliberately map to the same group; no source department is merged/deleted.
DO $$
DECLARE
  d record;
  v_group_id uuid;
BEGIN
  FOR d IN
    SELECT id, name, branch_id
    FROM public.departments
    WHERE is_active = true
    ORDER BY name
  LOOP
    IF lower(trim(d.name)) IN ('evangelism', 'evangelism and follow-up') THEN
      INSERT INTO public.department_leadership_groups(name, slug, branch_id)
      VALUES ('Evangelism and Follow-up', 'evangelism-follow-up', d.branch_id)
      ON CONFLICT (branch_id, slug) DO UPDATE
        SET name = EXCLUDED.name
      RETURNING id INTO v_group_id;
    ELSE
      INSERT INTO public.department_leadership_groups(name, slug, branch_id)
      VALUES (d.name, 'department-' || d.id::text, d.branch_id)
      ON CONFLICT (branch_id, slug) DO UPDATE
        SET name = EXCLUDED.name
      RETURNING id INTO v_group_id;
    END IF;

    INSERT INTO public.department_leadership_group_departments(group_id, department_id)
    VALUES (v_group_id, d.id)
    ON CONFLICT (department_id) DO UPDATE SET group_id = EXCLUDED.group_id;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.is_active_department_leader(
  p_user_id uuid,
  p_group_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.department_leader_appointments a
    WHERE a.user_id = p_user_id
      AND a.group_id = p_group_id
      AND a.deactivated_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_department_leader(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.set_department_leader(
  p_group_id uuid,
  p_user_id uuid,
  p_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT (
    public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'super_admin')
  ) THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.department_leadership_groups WHERE id = p_group_id) THEN
    RAISE EXCEPTION 'department leadership group not found';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'user profile not found';
  END IF;

  IF p_active THEN
    INSERT INTO public.department_leader_appointments(group_id, user_id, appointed_by)
    VALUES (p_group_id, p_user_id, v_uid)
    ON CONFLICT (group_id, user_id) WHERE deactivated_at IS NULL DO NOTHING;
  ELSE
    UPDATE public.department_leader_appointments
    SET deactivated_at = now(), deactivated_by = v_uid
    WHERE group_id = p_group_id AND user_id = p_user_id AND deactivated_at IS NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_department_leader(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_department_leader(uuid, uuid, boolean) TO authenticated;

-- Leaders can see a department-scoped worker summary. For the unified group,
-- members from both source department records are included.

CREATE OR REPLACE FUNCTION public.can_access_follow_up_leadership()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  RETURN public.has_role(v_uid, 'admin')
    OR public.has_role(v_uid, 'super_admin')
    OR EXISTS (
      SELECT 1 FROM public.department_leader_appointments a
      JOIN public.department_leadership_groups g ON g.id = a.group_id
      WHERE a.user_id = v_uid
        AND a.deactivated_at IS NULL
        AND g.slug = 'evangelism-follow-up'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_follow_up_leadership() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_follow_up_leadership() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_follow_up_leadership_summary()
RETURNS TABLE (
  worker_id uuid,
  worker_name text,
  worker_email text,
  open_assignments bigint,
  overdue_assignments bigint,
  completed_last_30_days bigint,
  calls_last_7_days bigint,
  latest_call_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_group_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;

  SELECT g.id INTO v_group_id
  FROM public.department_leadership_groups g
  WHERE g.slug = 'evangelism-follow-up'
  ORDER BY g.created_at
  LIMIT 1;

  IF v_group_id IS NULL OR NOT (
    public.has_role(v_uid, 'admin')
    OR public.has_role(v_uid, 'super_admin')
    OR public.is_active_department_leader(v_uid, v_group_id)
  ) THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  RETURN QUERY
  WITH workers AS (
    SELECT DISTINCT p.id, COALESCE(NULLIF(trim(p.full_name), ''), p.email) AS display_name, p.email
    FROM public.profiles p
    JOIN public.department_members dm ON dm.member_id = p.member_id
    JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE gd.group_id = v_group_id
      AND p.member_id IS NOT NULL
      AND ur.role IN ('worker', 'pastoral_team', 'admin', 'super_admin')
  )
  SELECT
    w.id,
    w.display_name,
    w.email,
    (SELECT count(*) FROM public.follow_up_assignments a
      WHERE a.assigned_to = w.id AND a.status = 'open'
        AND EXISTS (SELECT 1 FROM public.department_members dm
          JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
          WHERE dm.member_id = a.member_id AND gd.group_id = v_group_id))::bigint,
    (SELECT count(*) FROM public.follow_up_assignments a
      WHERE a.assigned_to = w.id AND a.status = 'open' AND a.due_date < CURRENT_DATE
        AND EXISTS (SELECT 1 FROM public.department_members dm
          JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
          WHERE dm.member_id = a.member_id AND gd.group_id = v_group_id))::bigint,
    (SELECT count(*) FROM public.follow_up_assignments a
      WHERE a.assigned_to = w.id AND a.status = 'completed'
        AND a.completed_at >= now() - interval '30 days'
        AND EXISTS (SELECT 1 FROM public.department_members dm
          JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
          WHERE dm.member_id = a.member_id AND gd.group_id = v_group_id))::bigint,
    (SELECT count(*) FROM public.follow_up_calls fc
      WHERE fc.called_by = w.id AND fc.call_date >= now() - interval '7 days'
        AND EXISTS (SELECT 1 FROM public.department_members dm
          JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
          WHERE dm.member_id = fc.member_id AND gd.group_id = v_group_id))::bigint,
    (SELECT max(fc.call_date) FROM public.follow_up_calls fc WHERE fc.called_by = w.id
      AND EXISTS (SELECT 1 FROM public.department_members dm
        JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
        WHERE dm.member_id = fc.member_id AND gd.group_id = v_group_id))
  FROM workers w
  ORDER BY w.display_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_follow_up_leadership_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_follow_up_leadership_summary() TO authenticated;

-- Assignment authority is now explicit: Admin/Super Admin or an active leader
-- of the unified Evangelism / Follow-up group. Ordinary department membership
-- alone does not grant assignment/reassignment authority.
CREATE OR REPLACE FUNCTION public.assign_follow_up(
  p_member_id uuid,
  p_assigned_to uuid,
  p_due_date date DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_group_id uuid;
  v_assignment_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;

  SELECT id INTO v_group_id
  FROM public.department_leadership_groups
  WHERE slug = 'evangelism-follow-up'
  ORDER BY created_at
  LIMIT 1;

  IF NOT (
    public.has_role(v_uid, 'admin')
    OR public.has_role(v_uid, 'super_admin')
    OR (v_group_id IS NOT NULL AND public.is_active_department_leader(v_uid, v_group_id))
  ) THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.members m
    JOIN public.department_members dm ON dm.member_id = m.id
    JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
    WHERE m.id = p_member_id
      AND m.membership_status = 'active'
      AND gd.group_id = v_group_id
  ) THEN
    RAISE EXCEPTION 'active Evangelism / Follow-up member not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    JOIN public.department_members dm ON dm.member_id = p.member_id
    JOIN public.department_leadership_group_departments gd ON gd.department_id = dm.department_id
    WHERE p.id = p_assigned_to
      AND gd.group_id = v_group_id
      AND ur.role IN ('worker', 'pastoral_team', 'admin', 'super_admin')
  ) THEN
    RAISE EXCEPTION 'invalid follow-up worker';
  END IF;

  UPDATE public.follow_up_assignments
  SET status = 'reassigned', completed_at = COALESCE(completed_at, now())
  WHERE member_id = p_member_id AND status = 'open';

  INSERT INTO public.follow_up_assignments(member_id, assigned_to, assigned_by, due_date, notes)
  VALUES (p_member_id, p_assigned_to, v_uid, p_due_date, NULLIF(trim(p_notes), ''))
  RETURNING id INTO v_assignment_id;

  RETURN v_assignment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_follow_up(uuid, uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_follow_up(uuid, uuid, date, text) TO authenticated;
