-- TASK-747: the 5-minute `publicApiAuthSpike` check filters on outcome IN ('unauthorized','forbidden') over the last
-- hour; with only the `minute` index it read every counter row of that hour (~940 rows per run, 1.9M rows/week in
-- production). A covering (outcome, minute) index lets it read only 401/403 rows. Expand-only.
CREATE INDEX IF NOT EXISTS public_api_events_outcome_minute ON public_api_events(outcome, minute, tenant_id, count);
