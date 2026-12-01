# n8n-nodes-simplynoted

n8n community nodes for [Simply Noted](https://simplynoted.com): send real, pen-written cards from any workflow, and start workflows when cards are delivered or QR codes are scanned. Built on the Simply Noted API v2.

## Install

In n8n, go to **Settings → Community Nodes → Install**, enter `n8n-nodes-simplynoted`, and confirm. The **Simply Noted** and **Simply Noted Trigger** nodes then appear in the nodes panel.

## Credentials

You need a Simply Noted account with API access. Create an account at [simplynoted.com](https://simplynoted.com), then get your API key and user ID from your account. In n8n, create a **Simply Noted API** credential with:

| Field | Notes |
|---|---|
| API Key | Sent as `x-api-key` |
| User ID | Sent as `x-user-id`; requests are scoped to this user |
| Base URL | Defaults to `https://live.simplynoted.com/api/v2` |

The credential test calls `GET /handwriting_styles`.

## Usage

### Send one handwritten card

1. Add the **Simply Noted** node and pick your credential.
2. Leave **Resource** on *Handwritten Card* and **Operation** on *Send*.
3. Choose a **Card Design** and a **Sender Profile** from the dropdowns.
4. Write the **Message**, or switch **Message Source** to use a saved template.
5. Map the recipient's name and address from an earlier node.

The output includes a `mailing_id` you can pass to **Mailing → Get Tracking** later.

### Mail a card to a whole list

1. Feed your recipients into **List → Create** with **Recipients** set to *One per Input Item*. All incoming items become one list.
2. Add a **Wait** node for about 60 seconds while Simply Noted processes the list.
3. Use **Mailing → Create** with a card design, message template, sender profile, and the new list.

### React when a card is delivered or scanned

Add the **Simply Noted Trigger** node, choose *Card Delivery Status Changed* or *QR Code Scanned*, and set how often to poll. Each recipient arrives as its own item with their name, address, status, and the mailing they belong to.

### Example workflows

Import any of these with **Workflows → Import from File**, then select your credential, card design, and sender profile:

| File | What it does |
|---|---|
| [send-thank-you-card.json](examples/send-thank-you-card.json) | Sends one thank-you card to a sample customer |
| [mail-a-list.json](examples/mail-a-list.json) | Builds a list from incoming items, waits for processing, and creates a mailing |
| [card-delivered-follow-up.json](examples/card-delivered-follow-up.json) | Fires hourly for newly delivered cards and builds a follow-up task |

Sending a card or creating a mailing mails real cards and uses your account balance. Use a sandbox account while testing.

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

Mailing and card design operations have a **Simplify** toggle (on by default) that returns the 10 most useful fields; turn it off for the raw API response.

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
npm install
npm run dev     # starts n8n with the nodes loaded and hot reload
npm run lint
npm run build
```

## Resources

- [Simply Noted API v2 reference](https://documenter.getpostman.com/view/3418100/2sAYHxoQAD)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE.md)
