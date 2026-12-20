- the human does ui testing, so don't do any smoke tests

- `src/lib/no-autofill.ts` exports a `noAutofill` Svelte action that sets `autocomplete="off"` plus
  vendor opt-outs (`data-1p-ignore`, `data-lpignore`, `data-bwignore`, `data-form-type`) on all
  inputs inside the node. Needed because `@svar-ui/svelte-core` `Combo` does not forward input
  attributes.

## Project Configuration

- **Language**: TypeScript
- **Package Manager**: pnpm
- **Add-ons**: prettier, eslint, tailwindcss, paraglide (translate everything to english (en) &
  swedish (sv)), ai-tools

---

You are able to use the Svelte MCP server, where you have access to comprehensive Svelte 5 and
SvelteKit documentation. Here's how to use the available tools effectively:

## Available Svelte MCP Tools:

### 1. list-sections

Use this FIRST to discover all available documentation sections. Returns a structured list with
titles, use_cases, and paths. When asked about Svelte or SvelteKit topics, ALWAYS use this tool at
the start of the chat to find relevant sections.

### 2. get-documentation

Retrieves full documentation content for specific sections. Accepts single or multiple sections.
After calling the list-sections tool, you MUST analyze the returned documentation sections
(especially the use_cases field) and then use the get-documentation tool to fetch ALL documentation
sections that are relevant for the user's task.

### 3. svelte-autofixer

Analyzes Svelte code and returns issues and suggestions. You MUST use this tool whenever writing
Svelte code before sending it to the user. Keep calling it until no issues or suggestions are
returned.

### 4. playground-link

Generates a Svelte Playground link with the provided code. After completing the code, ask the user
if they want a playground link. Only call this tool after user confirmation and NEVER if code was
written to files in their project.

## My learnings

- `StockMovementEditor` records are grouped by kind: the top buttons create a kind's _group_ (once;
  a group exists while it has rows), and each group has its own "+ <kind>" button that appends a row
  to it. Enter walks the row boxes in DOM order and, past the last box, focuses the row's group
  button. Rows are keyed by their index in `records` (`data-record-index`) because the groups are
  derived views of it. The keydown listener is attached in an `$effect` (not in markup) to avoid
  `a11y_no_noninteractive_element_interactions`. Groups can be collapsed (chevron in the heading,
  `collapsedKinds`); adding a row to a collapsed group reopens it, and group add buttons must stay
  outside the Enter navigation (they are skipped because `nextBox` ignores `button` targets). Rows
  also show the product's first bookkeeping tag (`productTagLabels`, from `listGroupProducts` +
  `listProductTags`). Sorting within a group only happens once a column header is pressed (pressing
  it again restores insertion order); a row without a product yet always sorts last so a newly added
  row appears at the bottom.
- `SearchSelect` (used by `/stock` and the movement rows) is a **bits-ui** `Combobox`
  (`type="single"`, filters on typed text, `inputValue` keeps the input in sync with `value`).
  bits-ui ignores Enter while the list is closed and selects the highlighted item while it is open —
  that is why the stock rows can advance focus on Enter without intercepting keys. Svar's `Combo`
  remains only in `UserList.svelte`.

- Editor field validation follows one pattern: `validate()` returns `{ field, message } | null`,
  `invalidField` holds the offending field key (a message string like `m.name_sv()`), and markup
  wires it to `errorSv`/`errorEn`, `error` or `class:field-error`. Never just return a message — the
  red border/highlight comes from `invalidField`.
- `ProductEditor` has a reduced "Alkohol" view: pass `showViewPicker` (used by `/products/new`) to
  get a segmented view picker (two icon-over-label buttons, one full-width rounded box);
  `simplifiedView` keeps Details, the stock switches + "Enhet", alcohol content and the bookkeeping
  tag dropdown and hides everything else. In that view Details and Lager render side by side
  (`.simplified-form`; other sections span both columns). `viewChoice` is persisted on the product
  in `ui_specialization` (`'alcohol'` = reduced; existing/copied products reload it), and is
  remembered per browser via `src/lib/product-view.ts` (`fed-admin:product-view`); the picker owns
  the choice after load. For non-ticket products the view drives `sales_stock`: switching to alcohol
  sets `i32::MAX`, back to full sets `0`, and a new product created in that view starts unlimited. A
  new product's managing group (`group_id`) comes from the `groupId` prop (`/products/new?group=`)
  or `resolveActiveGroup(inventoryGroupKey, …)`; `sales_target_id` still defaults to the first sales
  target, and activity/copy flows still win.

- Admin pages can remember an "active group" per page with `ActiveGroupPicker` +
  `src/lib/active-group.ts` (`fed-admin:active-group:<pageKey>` in localStorage; default = first
  directly-administered group by path). `/products` and `/stock` both pass
  `pageKey={inventoryGroupKey}` (`'inventory'`), so the two pages share one remembered group;
  `/products` lists only that group's products (visibility products hidden) via
  `/admin/groups/{id}/products`; the sidebar has a Products entry.
- Stock is shown for one group at a time: `/stock` is the group view (picker in the header, enable
  tracking inline), `/stock/[groupId]` only remembers the group and redirects to `/stock`. Movement
  editors stay under `/stock/[groupId]/movements/...`.
- New-activity preselection: the remembered `activities` group becomes `sales_target_group_id`,
  which the backend also inserts as an activity host (inviting the creator group is rejected).
  Changing the creator in the wizard updates the remembered group.

- The generated minilith paths include their version (`/v0/...`, `/v1/...`). `apiBaseUrl` is the
  origin only; every `api.*` call must spell out `/v0/...`, and so must hand-built URLs such as the
  OIDC `callback_url_v1` (`${apiBaseUrl}/v0/user/auth-callback/v1`).
- Products replaced ticket kinds: use `AdminProduct` + `/admin/products/{id}` (PUT is an upsert with
  a client-generated UUID). The activity "tickets" tab lists `listActivityProducts`; the
  `activityvisibility` product is the activity's base/visibility product.
- `activity_visibility` products are never listed as tickets; filter with `isVisibilityProduct`.
- Activity capacity is `max_tickets_per_user`; per-product stock is `sales_stock` (`undefined` = not
  automatically managed).
- The activity Tickets tab leads with the base ticket (`activity.base_ticket`, an
  `activity_visibility` product whose `allowed_group_ids` are edited by the "Who can see and buy
  this activity" picker), followed by a stacked capacity bar over the `sales_stock` of base + extra
  kinds. Extra `ticket` kinds are listed after it with "Reserved for: <allowed groups>" (server
  enforces these stay inside the base ticket's groups). Invites (`product_buyers`) are edited on the
  same tab via `list/invite/removeTicketBuyer`. The base placeholder may be **converted** into a
  real `ticket` (kind change on the product), after which it is both `baseTicketProduct` and a
  `ticket` kind: `extraTicketKinds` (regular kinds minus `baseTicketId`) must be used for anything
  rendered per product, or keyed `{#each}` blocks get duplicate keys.

- Time math that must agree with the backend uses `serverNow()` from `src/lib/server-clock.ts`
  (offset measured from `GET /v1/time` in `+layout.svelte`, `fed-admin:server-clock-offset-ms`).
  `releaseMissed(product)` in `src/lib/product.ts` (ticket, not released, `sales_start` older than
  the 5-minute grace) drives the warning pill (`ReleaseMissedPill`) and editor banner.

- Purchase totals in the admin UI must use each purchase's own amounts, never the current catalogue:
  each `AdminPurchasedAddon` carries `is_base_price` + `selected_options_prices` (aligned with
  `selected_options`) snapshotted at the original sale. Per the payout rule (reports show what the
  sales target group receives), use the snapshot sum — not `AdminPurchasedTicket.paid_price`, which
  is the current owner's payment and becomes the resale price after a resale. `PurchaseGrid` and
  `purchase-csv.ts` rely on this.

- Purchase ownership history renders as an indented timeline (`ol.history-timeline`) inside the
  purchase row; step badges use `purchases_history_{purchase,resale,transfer}` and refunds use the
  global `.pill.refunded` (defined in `src/routes/layout.css` + pink theme override).

- PoC "sales categories" (branch `activity-product-linking`, to be removed before main): mock data
  in `src/lib/sales-categories.ts` (localStorage `fed-admin:poc-sales-categories:<groupId>`),
  rendered as expandable rows (not boxes/popovers) on `/products` and in the activity editor's
  Länkning tab. `SearchSelect` takes `focusOnMount` to focus (and open) its input.
