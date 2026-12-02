# Desk

Desk is open-source project management for small teams that organise client work on their own server. It brings enquiries, contacts, Kanban tasks, staff and equipment reservations, project stock and actual costs together. A sample office installation shows how those pieces fit together. [Download the short demo (MP4, German)](docs/media/desk-kurzdemo.mp4)

## Get started

1. Download the source archive and `SHA256SUMS` from the [latest stable release](https://github.com/Vemoro/desk/releases/latest). Verify the archive before extracting it.
2. Follow the [standalone Docker Compose setup](docs/installation.md#eigenständiger-start-mit-docker-compose) in the extracted version. The guide is in German and includes the configuration, database migration and first administrator account.
3. Open Desk and create a contact and a project. Use the Kanban board and add staff or stock reservations as needed.

Desk runs independently. You can connect Haben for existing quotes and linked contacts or Zammad for ticket conversations. [Installation options](docs/installation.md) · [English product documentation](https://vemoro.de/en/desk/documentation/) · [German README](README.md) · [AGPL-3.0-only licence](LICENSE)
