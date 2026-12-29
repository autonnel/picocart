# Picocart

Open-source, self-hostable headless commerce backend. Picocart gives you a
product catalog, orders, and customers behind a clean admin UI, plus a
Shopify-Admin-compatible GraphQL API so existing Shopify client code can talk
to it with minimal changes.

Built with Astro, React, Prisma, and PostgreSQL. Runs on Node and Cloudflare
Workers.

## Features

- **Products** : variants, options, images, per-currency prices
  (compare-at supported), and optional inventory tracking per product
- **Orders** : line items, financial / fulfillment status, shipping and
  billing addresses, refunds, tracking numbers
- **Customers** : automatically created and updated from orders, with order
  count and total-spent stats
- **Admin UI** : Overview, Products, Orders, Customers, and Settings pages
  with server-side rendering, filtering, and pagination
- **Roles & permissions** : feature-based access control with built-in
  `admin` and `viewer` roles, plus custom roles
- **API keys** : token authentication for machine-to-machine access
- **Shopify-compatible Admin GraphQL API** : a practical subset covering
  products, variants, and orders
- **Storage** : S3-compatible object storage for product images
- **Two runtimes** : Node (standalone server or Docker) and Cloudflare Workers

## Quick start

Requirements: Node.js >= 20 and a PostgreSQL database.

```bash
git clone https://github.com/autonnel/picocart.git
cd picocart
npm install
cp .env.example .env   # then edit DATABASE_URL
npm run db:push        # create tables
npm run dev
```

Open `http://localhost:4322` and go to `/register` — on a fresh install the
first registered user becomes the administrator.

## Configuration

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | — (required) |
| `PORT` | HTTP port | `4322` |

Everything else — currencies, API keys, users, roles, and S3 storage — is
configured in the admin UI under **Settings**.

## Shopify-compatible API

Endpoint:

```
POST /admin/api/2024-01/graphql.json
```

Authenticate with an API key created under **Settings → API Keys**, sent as
either header:

```
X-Shopify-Access-Token: <token>
Authorization: Bearer <token>
```

The API implements the subset of the Shopify Admin GraphQL API needed for
catalog and order integration: product / variant queries (including
`contextualPricing` for multi-currency), order creation and lookup, and
refunds. It is not a complete Shopify implementation.

Two picocart-only operations serve shipment trackers:

- `query TrackedOrders($first: Int, $after: String, $updatedAtMin: DateTime, $createdAtMin: DateTime)`
  returns `trackedOrders { nodes pageInfo { hasNextPage endCursor } }`: orders
  that have a tracking number, oldest change first. Each node is the usual order
  plus `orderNumber`, `updatedAt`, `fulfillmentStatus` (`UNFULFILLED`, `SHIPPED`,
  `DELIVERED`), `trackingNumber` and `trackingCompany`.
- `mutation OrderFulfillmentUpdate($id: ID!, $status: String!)` sets the
  fulfillment status (needs a key with write access) and returns
  `orderFulfillmentUpdate { order userErrors }`.

### Typed metafields

Use **Settings → Custom data** to define fields for products, variants, orders, line items and customers. Choose the resource, then enter a display name, key and type. The display name can be changed later. A definition can be deleted only after all its values have been cleared. Managing definitions requires the **Settings: Custom data** permission.

Each record shows the defined fields by display name, with empty inputs for missing values. Product and variant values are saved with the product; each row on the **Variants** tab has a **Metafields** button that opens its fields. On orders and customers use **Save metafields**. Clear an input to remove that record's value. All API writers must use a definition created in advance for the matching owner type.

- `single_line_text_field` accepts nonempty text on one line.
- `number_decimal` accepts finite numbers or decimal strings. API responses return both types as strings.
- Keys must be unique within a resource type and use 2-64 ASCII letters, digits, underscores or hyphens. The settings API uses `displayName` for the editable label. Each owner supports up to 100 fields.

The GraphQL endpoint dispatches by operation name. Use the exact names and variable keys below. Owner GIDs use `Product`, `ProductVariant`, `Order`, `LineItem` or `Customer`. Write operations require a write-enabled key and take up to 25 fields in one transaction.

```graphql
mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { key type value }
    userErrors { field message }
  }
}
```

```json
{
  "metafields": [
    { "ownerId": "gid://shopify/Product/PRODUCT_ID", "key": "material", "type": "single_line_text_field", "value": "Cotton" },
    { "ownerId": "gid://shopify/Product/PRODUCT_ID", "key": "length_cm", "type": "number_decimal", "value": "32.5" }
  ]
}
```

```graphql
query Metafields($id: ID!) {
  node(id: $id) { ... on HasMetafields { metafields(first: 100) { nodes { key type value } } } }
}

mutation MetafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
  metafieldsDelete(metafields: $metafields) {
    deletedMetafields { ownerId key }
    userErrors { field message }
  }
}
```

For deletion, pass only `ownerId` and `key` per item. Product and order queries also return `metafields.nodes`. When creating an order, pass `order.metafields` or `order.lineItems[].metafields` without owner IDs. For the session API use `GET /api/metafields?ownerType=Product&id=PRODUCT_ID` and send one field with PUT or its key with DELETE. Product and variant create/update payloads also accept a full `metafields` array. Omitting the array preserves saved fields.

For an existing database apply the [metafields upgrade](prisma/upgrade/2026-12-28-metafields/1-before-deploy.sql) followed by the [custom data upgrade](prisma/upgrade/2026-12-28-custom-data/1-before-deploy.sql) and [admin permission upgrade](prisma/upgrade/2026-12-28-custom-data/2-admin-permission.sql) before deployment and regenerate the Prisma client. Existing definitions initially use their key as the display name.

When upgrading to key-only metafields, run the [key migration](prisma/upgrade/2026-12-28-metafield-keys/1-before-deploy.sql) before deployment. Resolve any duplicate keys for the same resource type before retrying. Once all instances are upgraded, run the [cleanup](prisma/upgrade/2026-12-28-metafield-keys/2-after-deploy.sql).

## Deployment

### Node / Docker

```bash
npm run build
npm start
```

A production `Dockerfile` is included; the container listens on port `4322`.

### Cloudflare Workers

```bash
npm run deploy:cf
```

This generates `wrangler.toml` from `wrangler.toml.template` (see
`scripts/generate-wrangler.mjs` for the required `CF_*` environment
variables), builds with the Cloudflare adapter, and deploys with Wrangler.

Alternatively, use Cloudflare's Git integration (Workers Builds) instead of
deploying from your machine: run `npm run generate:wrangler` once, commit the
resulting `wrangler.toml` to your own repository (it is listed in
`.gitignore` here, so remove that entry or `git add -f wrangler.toml`), then
connect the repository in the Cloudflare dashboard with build command
`npm run build:cf` and deploy command `npx wrangler deploy`. Every push to
your deploy branch then goes live automatically.

## Development

```bash
npm run dev            # dev server on :4322
npm test               # vitest (database-backed tests skip when no PostgreSQL is reachable)
npm run verify         # schema + types + tests + reference checks
npm run db:studio      # browse the database
```

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md).
Please report security issues privately as described in
[SECURITY.md](./SECURITY.md).

## License

[Apache-2.0](./LICENSE)
