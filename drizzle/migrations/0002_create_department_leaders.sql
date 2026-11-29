CREATE TABLE public.department_leaders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  appointed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  appointed_at timestamp with time zone NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  deactivated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  deactivated_at timestamp with time zone
);

GRANT SELECT ON public.department_leaders TO authenticated;
GRANT ALL ON public.department_leaders TO service_role;

ALTER TABLE public.department_leaders ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX department_leaders_one_active_per_user_department
  ON public.department_leaders (department_id, user_id)
  WHERE is_active;

CREATE INDEX department_leaders_department_active_idx
  ON public.department_leaders (department_id, is_active);

CREATE INDEX department_leaders_user_active_idx
  ON public.department_leaders (user_id, is_active);

CREATE OR REPLACE FUNCTION public.is_active_department_leader(
  p_user_id uuid,
  p_department_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.department_leaders dl
    WHERE dl.user_id = p_user_id
      AND dl.department_id = p_department_id
      AND dl.is_active
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_active_department_leader(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_active_department_leader(uuid, uuid) TO authenticated, service_role;

CREATE POLICY "Admins manage department leaders"
ON public.department_leaders
FOR ALL
TO authenticated
USING (public.is_admin((select auth.uid())))
WITH CHECK (public.is_admin((select auth.uid())));

CREATE POLICY "Active leaders read their department appointments"
ON public.department_leaders
FOR SELECT
TO authenticated
USING (
  public.is_active_department_leader((select auth.uid()), department_id)
  OR (user_id = (select auth.uid()) AND is_active)
);

CREATE OR REPLACE FUNCTION public.get_department_leaders(p_department_id uuid)
RETURNS TABLE (
  leader_id uuid,
  department_id uuid,
  user_id uuid,
  full_name text,
  email text,
  appointed_by uuid,
  appointed_by_name text,
  appointed_at timestamp with time zone,
  is_active boolean,
  deactivated_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT
    dl.id,
    dl.department_id,
    dl.user_id,
    COALESCE(p.full_name, p.email, 'Unknown user'),
    p.email,
    dl.appointed_by,
    COALESCE(appointer.full_name, appointer.email),
    dl.appointed_at,
    dl.is_active,
    dl.deactivated_at
  FROM public.department_leaders dl
  JOIN public.profiles p ON p.id = dl.user_id
  LEFT JOIN public.profiles appointer ON appointer.id = dl.appointed_by
  WHERE dl.department_id = p_department_id
  ORDER BY dl.is_active DESC, COALESCE(p.full_name, p.email), dl.appointed_at DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_department_leaders(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_department_leaders(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.appoint_department_leader(
  p_department_id uuid,
  p_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_leader_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.departments d WHERE d.id = p_department_id) THEN
    RAISE EXCEPTION 'Department not found';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id) THEN
    RAISE EXCEPTION 'Registered platform user not found';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.department_leaders dl
    WHERE dl.department_id = p_department_id
      AND dl.user_id = p_user_id
      AND dl.is_active
  ) THEN
    RAISE EXCEPTION 'This user is already an active leader of the department';
  END IF;

  UPDATE public.department_leaders dl
  SET
    is_active = true,
    appointed_by = auth.uid(),
    appointed_at = now(),
    deactivated_by = NULL,
    deactivated_at = NULL
  WHERE dl.id = (
    SELECT previous.id
    FROM public.department_leaders previous
    WHERE previous.department_id = p_department_id
      AND previous.user_id = p_user_id
      AND NOT previous.is_active
    ORDER BY previous.appointed_at DESC
    LIMIT 1
  )
  RETURNING dl.id INTO v_leader_id;

  IF NOT FOUND THEN
    INSERT INTO public.department_leaders (
      department_id,
      user_id,
      appointed_by,
      is_active
    )
    VALUES (p_department_id, p_user_id, auth.uid(), true)
    RETURNING id INTO v_leader_id;
  END IF;

  RETURN v_leader_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.appoint_department_leader(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.appoint_department_leader(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_department_leader_active(
  p_leader_id uuid,
  p_active boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_active AND EXISTS (
    SELECT 1
    FROM public.department_leaders current
    JOIN public.department_leaders other
      ON other.department_id = current.department_id
      AND other.user_id = current.user_id
      AND other.id <> current.id
      AND other.is_active
    WHERE current.id = p_leader_id
  ) THEN
    RAISE EXCEPTION 'This user already has another active appointment for the department';
  END IF;

  UPDATE public.department_leaders dl
  SET
    is_active = p_active,
    deactivated_by = CASE WHEN p_active THEN NULL ELSE auth.uid() END,
    deactivated_at = CASE WHEN p_active THEN NULL ELSE now() END
  WHERE dl.id = p_leader_id;

  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_department_leader_active(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_department_leader_active(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.remove_department_leader(p_leader_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  DELETE FROM public.department_leaders dl
  WHERE dl.id = p_leader_id;

  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.remove_department_leader(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_department_leader(uuid) TO authenticated, service_role;