# n8n-nodes-simplynoted

n8n community nodes for [Simply Noted](https://simplynoted.com): send real, pen-written cards from any workflow, and start workflows when cards are delivered or QR codes are scanned. Built on the Simply Noted API v2.

## Install

**Self-hosted n8n:** Settings → Community Nodes → Install → `n8n-nodes-simplynoted` (after the package is published to npm).

**Local development:**

```bash
npm install
npm run dev     # starts n8n with the nodes loaded and hot reload
```

## Credentials

Create a **Simply Noted API** credential with:

| Field | Notes |
|---|---|
| API Key | Sent as `x-api-key` |
| User ID | Sent as `x-user-id`; requests are scoped to this user |
| Base URL | Defaults to `https://live.simplynoted.com/api/v2` |

The credential test calls `GET /handwriting_styles`.

## Simply Noted node (actions)

| Resource | Operations |
|---|---|
| Handwritten Card | Send (custom message or template, QR URL override, `custom_1`–`custom_4` merge fields) |
| Mailing | Create, Get, Get Many, Cancel, Get Tracking, Get Recent Scans, Update Status (sandbox) |
| List | Create (one recipient per input item, or a JSON array), Get, Get Many |
| Message Template | Create, Get, Get Many, Update |
| Card Design | Create (from public image URLs), Get, Get Many |
| Sender Profile | Create, Get, Get Many, Update, Delete |
| Handwriting Style | Get Many |
| Sub User | Create, Get, Get Many |
| Account | Get Assets, Get Payment Method Status, Charge Payment Method |
| Partner Integration | Verify |

Every operation has an **Act on Behalf of User ID** option (`x-actor-id`). Cards, messages, lists, sender profiles and mailings are searchable dropdowns. The node is usable as an AI Agent tool.

Message merge tags: `{{greeting}}`, `{{sender_first_name}}`, `{{custom_1}}`–`{{custom_4}}`.

## Simply Noted Trigger node

API v2 has no outbound webhooks, so the trigger polls on the schedule you choose.

| Event | What fires |
|---|---|
| Card Delivery Status Changed | One item per recipient whose card moved to sent / in transit / delivered / failed (filterable; default: delivered) |
| QR Code Scanned | One item per new scan |
| Mailing Status Changed | A mailing moved to a new status (filterable) |
| New Mailing / New List / New Card Design / New Sender Profile | A new record appears |

Delivery and scan events watch either all recent mailings (configurable look-back and cap) or specific mailing IDs. The first poll records the current state without firing, so activating a workflow never floods it with history.

## Known gaps in the public API reference

- **Sub User → Create:** the request fields are not documented, so the node takes a raw JSON body.
- **Recent scans:** the response shape is not documented; the trigger looks for a `recent_scans` / `scans` array and de-duplicates by `id` (or by the whole scan object when there is no id).
- **Message templates → Get Many:** tries `GET /messages` and falls back to `GET /assets`.

## Develop

```bash
npm run build
npm run lint
```
