# Contributing to Desk

[Deutscher Beitragsleitfaden](CONTRIBUTING.md)

You can test workflows with sample data, report a problem, improve the documentation or submit a change. Issues and pull requests are welcome in English or German. Desk’s interface and internal development guide are in German.

## Find a task or report a problem

- Check [open issues](https://github.com/Vemoro/desk/issues) and the [roadmap](docs/roadmap.en.md). Look for unassigned issues labelled [good first issue](https://github.com/Vemoro/desk/labels/good%20first%20issue) or [help wanted](https://github.com/Vemoro/desk/labels/help%20wanted).
- For a general question or to discuss an idea before proposing a change, use [GitHub Discussions](https://github.com/Vemoro/desk/discussions).
- For a new [bug report or feature suggestion](https://github.com/Vemoro/desk/issues/new/choose), include the version you tested, the workflow involved and a concrete example. Add new evidence to the existing issue if the topic is already tracked.
- Use fictional or anonymised data in logs, examples and screenshots. Report potential vulnerabilities or sensitive information through the [private security contact](SECURITY.en.md).

## Run a local copy

Use the Bun version in [`package.json`](package.json) and a local PostgreSQL instance. The repository’s development Compose file starts PostgreSQL on localhost port 5438. Production installations have a [separate guide](docs/installation.md).

From your Desk checkout in Bash, start the database, prepare the environment file and install dependencies.

```bash
docker compose up -d db
test -e .env || cp .env.example .env
bun install --frozen-lockfile
```

In `.env`, verify the local `DATABASE_URL` and set `DESK_AUTH_SECRET` to a new random value of at least 32 characters. For example, generate one using `openssl rand -hex 32`. Keep `.env` out of your commit. Wait for PostgreSQL to accept connections, then migrate and create a local administrator. Use a password with 12 to 200 characters.

```bash
bun run migrate
read -rs -p "Local Desk admin password: " DESK_ADMIN_PASSWORD
printf '\n'
export DESK_ADMIN_PASSWORD
bun run admin admin@example.test "Desk Admin"
unset DESK_ADMIN_PASSWORD
bun run dev --port 5173 --strictPort
```

Open [localhost:5173](http://localhost:5173), sign in with the account you just created and open **Projekte**. If you change ports, set `DESK_ORIGIN` to the browser address. For the built-in office installation and event examples, the [isolated demo database instructions](docs/entwicklung.md#befehle-und-screenshot-workflow) use a database whose name ends in `_demo`.

## Submit a contribution

1. Pick a free issue and [claim it on the roadmap](docs/roadmap.en.md#claim-and-release-an-issue). If assignment fails, leave a comment in the issue so others can see what you intend to work on.
2. Create a topic branch in your fork. Run the smallest check that exercises your change, then run the wider checks required by the [development guide](docs/entwicklung.md#befehle-und-screenshot-workflow). For example, `python3 scripts/check-workflow-docs.py` checks links and skill entrypoints for changes to this guide. Application changes use `bun run check` and the relevant tests. Integration and browser tests need separate databases ending in `_test` and `_demo`.
3. Open a pull request using the [PR template](.github/pull_request_template.md). Include the issue, behaviour change, checks you ran, and any upgrade implications. For interface changes, capture comparable before and after screenshots with sample data. Disclose substantial AI assistance.

The [review rules](docs/entwicklung.md#änderungen-prüfen) cover self-review, independent review, CI and maintainer approval. Coding agents should also read [AGENTS.md](AGENTS.md).
