-- Apply to the target Supabase project with Cron and pg_net enabled.
-- Create Vault secrets solis_project_url and solis_cron_secret beforehand.
-- Deploy sync-solis with --no-verify-jwt. It validates x-solis-cron-secret.
-- Set the Edge Function SOLIS_CRON_SECRET to the same value as the Vault secret.

DO $$
BEGIN
  IF (
    SELECT count(DISTINCT name)
    FROM vault.decrypted_secrets
    WHERE name IN ('solis_project_url', 'solis_cron_secret')
      AND nullif(trim(decrypted_secret), '') IS NOT NULL
  ) <> 2 THEN
    RAISE EXCEPTION 'Configure solis_project_url and solis_cron_secret in Vault first';
  END IF;
END $$;

SELECT cron.schedule(
  'power2go-solis-edge-15min',
  '*/15 * * * *',
  $job$
  SELECT net.http_post(
    url := rtrim((SELECT decrypted_secret FROM vault.decrypted_secrets
      WHERE name = 'solis_project_url'), '/') || '/functions/v1/sync-solis',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-solis-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets
        WHERE name = 'solis_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);
