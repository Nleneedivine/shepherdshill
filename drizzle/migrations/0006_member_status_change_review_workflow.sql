-- Controlled review workflow for reported member relocation or departure.
-- The member remains active until an administrator approves the final decision.
CREATE TABLE public.member_status_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
  reported_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('relocation', 'voluntary_departure', 'transfer_to_another_church')),
  details text NOT NULL CHECK (length(trim(details)) > 0),
  status text NOT NULL DEFAULT 'pending_leader_review'
    CHECK (status IN ('pending_leader_review', 'escalated_to_pastors', 'pending_admin_approval', 'approved', 'rejected')),
  current_membership_status text NOT NULL,
  requested_membership_status text NOT NULL DEFAULT 'inactive',
  leader_reviewed_by uuid REFERENCES auth.users(id),
  leader_reviewed_at timestamptz,
  leader_notes text,
  pastor_reviewed_by uuid REFERENCES auth.users(id),
  pastor_reviewed_at timestamptz,
  pastor_notes text,
  admin_decided_by uuid REFERENCES auth.users(id),
  admin_decided_at timestamptz,
  admin_decision text CHECK (admin_decision IN ('approved', 'rejected')),
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX member_status_change_requests_member_idx ON public.member_status_change_requests(member_id, created_at DESC);
CREATE INDEX member_status_change_requests_status_idx ON public.member_status_change_requests(status, created_at DESC);
CREATE UNIQUE INDEX member_status_change_requests_one_pending_per_member ON public.member_status_change_requests(member_id)
  WHERE status IN ('pending_leader_review', 'escalated_to_pastors', 'pending_admin_approval');
ALTER TABLE public.member_status_change_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_status_change_requests FROM PUBLIC, anon, authenticated;

-- Keep the review permission aligned with both eligible departments.
CREATE OR REPLACE FUNCTION public.is_follow_up_leader(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $fn$
  SELECT p_user_id IS NOT NULL AND (
    public.is_admin(p_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.department_leaders dl
      JOIN public.departments d ON d.id = dl.department_id
      WHERE dl.user_id = p_user_id
        AND dl.is_active
        AND d.is_active
        AND lower(trim(d.name)) IN (
          'evangelism', 'follow-up', 'follow up',
          'evangelism and follow-up', 'evangelism and follow up'
        )
    )
  );
$fn$;
REVOKE EXECUTE ON FUNCTION public.is_follow_up_leader(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_follow_up_leader(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_member_status_review_pastor(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
  SELECT p_user_id IS NOT NULL AND (
    public.has_role(p_user_id, 'senior_pastor') OR public.has_role(p_user_id, 'pastoral_team')
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_member_status_review_pastor(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_member_status_review_pastor(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_member_status_change_review_permissions()
RETURNS TABLE(can_view boolean, can_leader_review boolean, can_pastor_review boolean, can_admin_decide boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
  SELECT
    (public.is_admin(auth.uid()) OR public.is_follow_up_leader(auth.uid()) OR public.is_member_status_review_pastor(auth.uid())),
    public.is_follow_up_leader(auth.uid()),
    (public.is_member_status_review_pastor(auth.uid()) OR public.is_admin(auth.uid())),
    public.is_admin(auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION public.get_member_status_change_review_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_status_change_review_permissions() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submit_member_status_change_request(p_member_id uuid, p_reason text, p_details text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE v_request_id uuid; v_current_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_reason NOT IN ('relocation', 'voluntary_departure', 'transfer_to_another_church') THEN RAISE EXCEPTION 'Choose a valid reason for the reported change'; END IF;
  IF NULLIF(trim(p_details), '') IS NULL THEN RAISE EXCEPTION 'Please record what the person communicated'; END IF;
  IF NOT (public.is_follow_up_leader(auth.uid()) OR EXISTS (
    SELECT 1 FROM public.follow_up_assignments a
    WHERE a.member_id = p_member_id AND a.assigned_to = auth.uid() AND a.status = 'open'
  )) THEN RAISE EXCEPTION 'Only the assigned follow-up worker or a Follow-Up leader can submit this report'; END IF;
  SELECT membership_status INTO v_current_status FROM public.members WHERE id = p_member_id FOR UPDATE;
  IF NOT FOUND OR v_current_status <> 'active' THEN RAISE EXCEPTION 'Only an active member can be submitted for status review'; END IF;
  INSERT INTO public.member_status_change_requests(member_id, reported_by, reason, details, current_membership_status)
  VALUES (p_member_id, auth.uid(), p_reason, trim(p_details), v_current_status)
  RETURNING id INTO v_request_id;
  RETURN v_request_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'This person already has a membership-status review in progress';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.submit_member_status_change_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_member_status_change_request(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_member_status_change_requests(p_limit integer DEFAULT 100)
RETURNS TABLE (
  request_id uuid, member_id uuid, member_name text, phone_primary text, reason text, details text, status text,
  current_membership_status text, requested_membership_status text, reported_by_name text, reported_at timestamptz,
  leader_name text, leader_reviewed_at timestamptz, leader_notes text, pastor_name text, pastor_reviewed_at timestamptz,
  pastor_notes text, admin_name text, admin_decided_at timestamptz, admin_decision text, admin_notes text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE v_uid uuid := auth.uid(); v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
BEGIN
  IF v_uid IS NULL OR NOT (public.is_admin(v_uid) OR public.is_follow_up_leader(v_uid) OR public.is_member_status_review_pastor(v_uid)) THEN
    RAISE EXCEPTION 'Not authorized to view membership-status reviews';
  END IF;
  RETURN QUERY
  SELECT r.id, m.id, trim(concat_ws(' ', m.first_name, m.last_name)), m.phone_primary,
    r.reason, r.details, r.status, r.current_membership_status, r.requested_membership_status,
    COALESCE(reporter.full_name, reporter.email, 'Unknown reporter'), r.created_at,
    COALESCE(leader.full_name, leader.email), r.leader_reviewed_at, r.leader_notes,
    COALESCE(pastor.full_name, pastor.email), r.pastor_reviewed_at, r.pastor_notes,
    COALESCE(admin_user.full_name, admin_user.email), r.admin_decided_at, r.admin_decision, r.admin_notes
  FROM public.member_status_change_requests r
  JOIN public.members m ON m.id = r.member_id
  LEFT JOIN public.profiles reporter ON reporter.id = r.reported_by
  LEFT JOIN public.profiles leader ON leader.id = r.leader_reviewed_by
  LEFT JOIN public.profiles pastor ON pastor.id = r.pastor_reviewed_by
  LEFT JOIN public.profiles admin_user ON admin_user.id = r.admin_decided_by
  WHERE public.is_admin(v_uid) OR public.is_follow_up_leader(v_uid)
    OR (public.is_member_status_review_pastor(v_uid) AND r.status = 'escalated_to_pastors')
  ORDER BY CASE r.status WHEN 'pending_leader_review' THEN 0 WHEN 'escalated_to_pastors' THEN 1 WHEN 'pending_admin_approval' THEN 2 ELSE 3 END, r.created_at DESC
  LIMIT v_limit;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_member_status_change_requests(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_status_change_requests(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_member_status_change_request(p_request_id uuid, p_decision text, p_notes text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
BEGIN
  IF NOT public.is_follow_up_leader(auth.uid()) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_decision NOT IN ('confirm', 'escalate') THEN RAISE EXCEPTION 'Invalid leader review decision'; END IF;
  UPDATE public.member_status_change_requests
  SET status = CASE WHEN p_decision = 'confirm' THEN 'pending_admin_approval' ELSE 'escalated_to_pastors' END,
      leader_reviewed_by = auth.uid(), leader_reviewed_at = now(), leader_notes = NULLIF(trim(p_notes), ''), updated_at = now()
  WHERE id = p_request_id AND status = 'pending_leader_review';
  IF NOT FOUND THEN RAISE EXCEPTION 'This request is no longer awaiting leader review'; END IF;
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.review_member_status_change_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_member_status_change_request(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.pastor_review_member_status_change_request(p_request_id uuid, p_notes text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
BEGIN
  IF NOT (public.is_member_status_review_pastor(auth.uid()) OR public.is_admin(auth.uid())) THEN RAISE EXCEPTION 'Not authorized for pastoral review'; END IF;
  IF NULLIF(trim(p_notes), '') IS NULL THEN RAISE EXCEPTION 'Please record the pastoral review'; END IF;
  UPDATE public.member_status_change_requests
  SET status = 'pending_admin_approval', pastor_reviewed_by = auth.uid(), pastor_reviewed_at = now(),
      pastor_notes = trim(p_notes), updated_at = now()
  WHERE id = p_request_id AND status = 'escalated_to_pastors';
  IF NOT FOUND THEN RAISE EXCEPTION 'This request is no longer awaiting pastoral review'; END IF;
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.pastor_review_member_status_change_request(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pastor_review_member_status_change_request(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.decide_member_status_change_request(p_request_id uuid, p_decision text, p_notes text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public'
AS $$
DECLARE v_member_id uuid;
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'Only an administrator can make the final membership-status decision'; END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN RAISE EXCEPTION 'Invalid admin decision'; END IF;
  SELECT member_id INTO v_member_id FROM public.member_status_change_requests
  WHERE id = p_request_id AND status = 'pending_admin_approval' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This request is not awaiting admin approval'; END IF;
  UPDATE public.member_status_change_requests
  SET status = p_decision, admin_decision = p_decision, admin_decided_by = auth.uid(),
      admin_decided_at = now(), admin_notes = NULLIF(trim(p_notes), ''), updated_at = now()
  WHERE id = p_request_id;
  IF p_decision = 'approved' THEN
    UPDATE public.members SET membership_status = 'inactive' WHERE id = v_member_id AND membership_status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'Member status changed before approval; review the record manually'; END IF;
  END IF;
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.decide_member_status_change_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_member_status_change_request(uuid, text, text) TO authenticated, service_role;
