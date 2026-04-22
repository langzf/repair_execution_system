# Callback Policy

- Prefer PATCH on existing repair task endpoint.
- Retries: exponential backoff (3 attempts) for transient 5xx/network failures.
- Do not retry on 4xx except 409 conflict where state should be refreshed.
