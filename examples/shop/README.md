# A shop with four containers

A small shop to look at with the [VS Code extension](https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension): four containers and 20 services, in folders. There is no server and no database: the tables are in memory.

```text
app            what everything shares: configuration, logger, clock, database, mailer
└─ store       products, prices, stock, orders, search
   ├─ checkout     one order, from the cart to the receipt
   └─ backoffice   the sales report and the products to order again
```

## Run it

```bash
npm install
npm run check
npm run build
npm start
```

`npm start` prints:

```text
Coffee mug, 9.00 EUR
Coffee beans, 12.00 EUR
[shop] ada@example.com pays 40.90 EUR
[shop] mail to ada@example.com: receipt of order-1 (Corner Shop)
[shop] ada@example.com wins 40 points
order-1 is on its way
[back office] orders: 1, 40.90 EUR
[back office] to order again: Coffee mug
```

## Look at it in VS Code

Open this folder, then run **NeoSyringe: Show Dependency Graph**.

- Select `Checkout`: its line goes through three containers, down to `Database`.
- Select `Logger` in `backoffice`: it hides the logger of `app`, in this container only.
- Select `OrderListener`: one token, two registrations. `OrderEvents` reads them with `resolveAll`.
- Open **Generated code** on `Checkout`: you see what the build writes.

## Break it

Make one of these changes and save the file. The map and the side bar show the error, and `npm run check` prints it.

| Change | Error |
|---|---|
| In `src/checkout/checkout.container.ts`, remove `{ token: TaxCalculator },` | [`NEO_MISSING_PROVIDER`](https://djodjonx.github.io/neosyringe/api/errors#neo-missing-provider): `Checkout` needs it |
| In `src/app.container.ts`, write `{ token: Clock },` twice | [`NEO_DUPLICATE_PROVIDER`](https://djodjonx.github.io/neosyringe/api/errors#neo-duplicate-provider) |

Undo the change: the error goes.
