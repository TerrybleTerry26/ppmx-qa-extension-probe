# QA Extension Probe

A minimal PPM Express extension, built for QA of the Extensions Marketplace. It shows each step of the platform contract on screen:

1. **Connection**: the handshake with the PPM Express host window (`ppmx_extension_request_connection`, protocol 1.0.0).
2. **Context**: what the host sends back (tenant, user, entity).
3. **Projects**: up to 10 projects from the PPM Express Public API v2.0, called with the access token the host provides. Errors show the HTTP status and body.
4. **Build**: version, build date and server start time, so you can see which deployment is running.

The access token is never shown or logged; only its length is displayed.

## Endpoints

| Path | Purpose |
|---|---|
| `GET /` | The probe page |
| `GET /metadata` | Extension metadata for the admin site's "Read from container": EmbeddedContent, Normal, one location (`ProjectsPageActions`) |
| `GET /health` | Liveness and version (JSON) |
| `GET /ppmx/<path>` | Proxy to `{PPMX_API_URL}/v2.0/<path>`, forwarding the caller's `Authorization` header. GET only |

Unknown paths return a JSON 404, not the page, so `/metadata` problems are obvious.

## Configuration

| Env var | Default |
|---|---|
| `PORT` | `8080` |
| `PPMX_API_URL` | `https://app-ppmx-qaz-us-publicapi.azurewebsites.net` (QAZ US) |
| `CONTAINER_APP_NAME` | container hostname |

## Run locally

```bash
node server.js
```

Then open http://localhost:8080. Outside PPM Express the page reports "Not inside PPM Express". That's expected.

No npm dependencies. The Docker image is `node:22-alpine` and listens on 8080.

Test project, not production code. Safe to delete.
