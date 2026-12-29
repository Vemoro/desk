<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/marke/desk-logo-dunkel.svg">
  <img src="docs/marke/desk-logo-hell.svg" alt="Desk" width="200">
</picture>

# Vemoro Desk

**Desk is self-hosted project and resource planning for small service teams.** Keep client enquiries, Kanban tasks, staff and equipment bookings, stock movements and project costs together, from the first contact to the invoice reference. Desk is open source under [AGPL-3.0-only](LICENSE).

[Deutsche README](README.md) · [Product site](https://vemoro.de/en/desk/) · [Video demo](#see-desk-in-action) · [Latest stable release](https://github.com/Vemoro/desk/releases/latest) · [Quickstart](#get-started) · [Contributing](CONTRIBUTING.en.md)

## See Desk in action

The [41-second workflow demo (MP4)](docs/media/desk-project-workflow-v0.4.0.0.mp4) follows a job in Desk 0.4.0.0 from a new contact through tasks, resources, stock and actual costs to the invoice reference. The recording is silent, with a German interface and English captions.

The [34-second office installation walkthrough (MP4)](docs/media/desk-kurzdemo.mp4) shows the project views in Desk 0.3.0.0 with German captions. Both videos use fictional data.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/controlling-dunkel.png">
  <img src="docs/screenshots/controlling-hell.png" alt="Desk 0.4.0.0 compares planned purchases with a recorded cost for a sample event project." width="960">
</picture>

[Mobile stock view](docs/screenshots/projektlager-hell-handy.png) · [More application screenshots](docs/desk.md#ansichten)

## Features

| Area | What you can do in Desk |
| --- | --- |
| **CRM and projects** | Capture enquiries with a contact and a project. Check for possible contact duplicates, filter project records and export the visible projects and contacts as CSV. Keep quote and invoice references on the project. |
| **Kanban and scheduling** | Assign and schedule cards with descriptions. Open due tasks directly from the overview. Plan staff, equipment and materials across projects and check for booking conflicts when confirming reservations. |
| **Estimates and stock** | Plan purchasing and sales separately. Export sales items for a quote. Track available, reserved and physical stock by location and record receipts, issues, returns and consumption. |
| **Project costs** | Compare planned purchases with actual costs. Assign documents manually or import a reviewed CSV and export the visible costs for a project. |
| **Communication** | Keep external links and notes on the project. Connect Zammad to work with linked tickets, add internal notes and send replies with a PDF attachment. |
| **Team and API** | Assign administrator and team member roles, sign in with a password or passkey and install Desk as a web app on Android or Windows. Connect other tools through the versioned REST API with OpenAPI and revocable tokens. |

## Optional integrations

Desk runs independently. With a supported [Haben](https://haben.app/) connection, Desk can prepare quote drafts, read quote status and sync individually linked contacts when requested. Send quotes and issue invoices in Haben or your chosen billing system. Desk stores their references on the project.

Connect [Zammad](https://zammad.com/) to create or link tickets, read conversations, add internal notes and send replies with PDF attachments.

In Desk 0.4.0.0 and the source for 0.5.0.0, import actual project costs from CSV or assign receipts manually. Check the [latest release](https://github.com/Vemoro/desk/releases/latest) for the version currently available. Direct import has been tested in the Desk development branch against Haben's API for posted actual costs. For production use, install released versions of both applications that support the import. [Cost integration status](https://github.com/Vemoro/desk/issues/6)

## Get started

- **Prebuilt image for Linux/amd64.** Use the [verified Desk 0.5.0.0 Compose installer](docs/installation.en.md#prebuilt-image-for-linuxamd64) to start Desk without a source build.
- **Build from source.** Download the archive and `SHA256SUMS` from the [latest stable release](https://github.com/Vemoro/desk/releases/latest) and follow the [source quickstart](docs/installation.en.md#1-download-and-verify-the-source-archive).

After signing in, create a contact and a project. Use the Kanban board and add staff or stock reservations as needed.

[English product documentation](https://vemoro.de/en/desk/documentation/) · [Local development quickstart](CONTRIBUTING.en.md#run-a-local-copy) · [Roadmap](docs/roadmap.en.md) · [Private security reporting](SECURITY.en.md)
