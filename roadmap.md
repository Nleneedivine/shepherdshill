# Admin Navigation Repair

- [ ] Reproduce the delayed desktop menu, missing mobile navigation, and dashboard placeholder while signed in as an administrator.
- [ ] Trace role loading, route layouts, and navigation state; implement the smallest responsive fix without changing permissions or destinations.
- [ ] Add focused regression checks for immediate role-aware navigation and dashboard loading behavior.
- [ ] Verify desktop Dashboard → House Fellowship Centres → Dashboard, mobile menu open/close and navigation, keyboard/touch-accessible controls, tests, and build.

# Registration Draft Recovery

- [x] Inspect existing migration, recovery handler, administrator controls, and live schema/history.
- [x] Apply the original recovery migration through the supported tracked workflow and deploy the existing handler.
- [x] Verify live administrator restore/link creation/revocation and unsigned valid/invalid/expired/revoked recovery; remove synthetic drafts and links. Original 28-row fingerprint unchanged.
- [x] Run 13 recovery tests and Deno check for the recovery handler; latest automatic build passed. Applicant continuation/autosave/submission and a separate ordinary-admin account were not tested.

# Department Leadership Phase (previous, outside this request)

- [x] Audit existing department administration, Follow-Up worker workspace, navigation, schema, and authorization.
- [x] Add department-specific appointments with multiple active leaders and server-side administration controls.
- [ ] Extend the existing department administration page for appointing, deactivating, reactivating, and removing leaders.
- [ ] Add a Follow-Up Leader Dashboard with team metrics, assignments, calls needing attention, worker workloads, and assign/reassign controls.
- [ ] Add conditional leadership navigation while preserving both existing worker tabs and manual call reporting.
- [ ] Run typecheck, available tests, permission checks, and signed-in browser verification; record any untested flows.
