-- Secure, expiring bearer links for applicants to recover abandoned registration drafts.
CREATE TABLE public.form_draft_recovery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES public.form_drafts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
ALTER TABLE public.form_draft_recovery_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.form_draft_recovery_tokens FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.form_draft_recovery_tokens TO authenticated;
CREATE POLICY "Admins manage draft recovery links"
  ON public.form_draft_recovery_tokens FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));
CREATE INDEX form_draft_recovery_tokens_draft_idx ON public.form_draft_recovery_tokens(draft_id);

-- Admins may reopen an expired draft; applicants still cannot update another user's row.
CREATE POLICY "Admins restore abandoned drafts"
  ON public.form_drafts FOR UPDATE TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));
