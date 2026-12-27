# Desk roadmap

[Deutsche Roadmap](roadmap.md) · [Live project board](https://github.com/orgs/Vemoro/projects/2) · [Latest stable release](https://github.com/Vemoro/desk/releases/latest)

Desk supports small teams from a client enquiry to a recorded invoice reference. The common workflow covers contacts, projects, Kanban tasks, staff and equipment reservations, estimates, project inventory, actual costs and the REST API. Sample office installation and event projects exercise the same workflow. [Agreed scope](https://github.com/Vemoro/desk/issues/1)

Haben and Zammad can supplement this workflow for quotes, billing and ticket conversations. The project still works with manual references, external links and notes. See the [integration overview](../README.en.md#optional-integrations) for current capabilities and dependencies.

## Read the board

| Board label | Meaning |
| --- | --- |
| **Später** | Later, or waiting for prerequisite work |
| **Geplant** | Reviewed and ready to be picked up |
| **In Arbeit** | In progress or under review |
| **Externe integrationen** | Requires a change in another project |
| **Im nächsten Release** | Merged and queued for a release |
| **Erledigt** | Delivery verified. For repository documentation, this may be the merge into the default branch. |

Use the board for current work and the release notes for what has shipped. For the release verification process and planning rules, see the [German development guide](entwicklung.md#entwicklungsrunden-für-agenten).

## Claim and release an issue

On an unassigned open issue under **Geplant** or **In Arbeit**, post a new comment with `/uebernehmen` or `/übernehmen` at the start of a line. The issue moves to **In Arbeit** after GitHub confirms the assignment. To release your assignment, use `/freigeben`. Commands in quotations or code blocks have no effect.

Each person can hold up to ten active issue cards at a time. For assignments created through the bot, a reminder follows after 14 days without a response. Seven more days without a response may release the assignment. A comment from the assignee resets the timer. An open pull request, including a draft, protects the assignment if it references the issue with a line such as `Refs #123`. The [German roadmap](roadmap.md#issues-übernehmen-und-freigeben) documents the full rules and exceptions.
