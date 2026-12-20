# Desk

Desk is open-source project management for small teams that organise client work on their own server. It brings enquiries, contacts, Kanban tasks, staff and equipment reservations, project stock and actual costs together. A sample office installation shows how those pieces fit together. [Download the short demo (MP4, German)](docs/media/desk-kurzdemo.mp4)

## Features

| Area | What you can do in Desk |
| --- | --- |
| **CRM and projects** | Capture enquiries with a contact and a project. Check for possible contact duplicates, filter project records and export the visible projects and contacts as CSV. Keep quote and invoice references on the project. |
| **Kanban and scheduling** | Assign and schedule cards with descriptions. Open due tasks directly from the overview. Plan staff, equipment and materials across projects and check for booking conflicts when confirming reservations. |
| **Estimates and stock** | Plan purchasing and sales separately. Export sales items for a quote. Track available, reserved and physical stock by location and record receipts, issues, returns and consumption. |
| **Project costs** | Compare planned purchases with actual costs. Assign documents manually or import a reviewed CSV and export the visible costs for a project. |
| **Communication** | Keep external links and notes on the project. Connect Zammad to work with linked tickets, add internal notes and send replies with a PDF attachment. |
| **Team and API** | Assign administrator and team member roles, sign in with a password or passkey and install Desk as a web app on Android or Windows. Connect other tools through the versioned REST API with OpenAPI and revocable tokens. |

## Get started

1. Download the source archive and `SHA256SUMS` from the [latest stable release](https://github.com/Vemoro/desk/releases/latest). Verify the archive before extracting it.
2. Follow the [standalone Docker Compose setup](docs/installation.md#eigenständiger-start-mit-docker-compose) in the extracted version. The guide is in German and includes the configuration, database migration and first administrator account.
3. Open Desk and create a contact and a project. Use the Kanban board and add staff or stock reservations as needed.

Desk runs independently. Connect a supported Haben instance to create quote drafts, read quote status and sync linked contacts. Quotes are sent and invoices are issued in Haben or your billing system. [Installation options](docs/installation.md) · [English product documentation](https://vemoro.de/en/desk/documentation/) · [German README](README.md) · [AGPL-3.0-only licence](LICENSE)
