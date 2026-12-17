-- Local development only. Inside Docker the API gateway is reachable as http://kong:8000.
select vault.create_secret('http://kong:8000/functions/v1', 'functions_url');
select vault.create_secret('local-cron-secret', 'cron_secret');
