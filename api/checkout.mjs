const products = new Map([
  ["craftiva-trivet-set", { name: "Magnetic Trivet Set: Leaf & Acorn", cents: 4495 }],
  ["craftiva-medal-display", { name: "Solid Wood Medal Hanger Display", cents: 4949 }],
]);

const squareVersion = "2026-11-18";
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const maxQuantity = 99;
const promotionEndsAt = Date.parse("2027-01-17T00:00:00-05:00");
const discountPercent = new Map([["craftiva-trivet-set", 20], ["craftiva-medal-display", 10]]);

function itemDiscount(id, quantity) {
  return Math.round(products.get(id).cents * quantity * discountPercent.get(id) / 100);
}

function discountFor(cart, promotionActive = true) {
  if (!promotionActive) return 0;
  return Array.from(cart).reduce((total, [id, quantity]) => total + itemDiscount(id, quantity), 0);
}

function parseProducts(value) {
  if (!value || value.length > 1024) return null;

  const quantities = new Map();
  for (const entry of value.split(",")) {
    const match = /^([a-z0-9-]+):([1-9]\d?)$/.exec(entry);
    if (!match || !products.has(match[1])) return null;

    const [, id, count] = match;
    const quantity = (quantities.get(id) ?? 0) + Number(count);
    if (quantity > maxQuantity) return null;
    quantities.set(id, quantity);
  }
  return quantities;
}

function page(content, status = 200, extraHeaders = {}) {
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Checkout | Craftiva Studio</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <main class="section">
    <div class="section__inner">
      <p class="eyebrow">Craftiva Studio</p>
      ${content}
    </div>
  </main>
</body>
</html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": "default-src 'none'; style-src 'self'; frame-ancestors 'none'",
      ...extraHeaders,
    },
  });
}

function cartPage(cart, key, sandbox, error = "", promotionActive = true) {
  let subtotal = 0;
  const rows = Array.from(cart, ([id, quantity]) => {
    const { name, cents } = products.get(id);
    const lineTotal = quantity * cents;
    subtotal += lineTotal;
    return `<li>${name.replaceAll("&", "&amp;")} × ${quantity} · ${money.format(lineTotal / 100)}</li>`;
  }).join("");
  const selection = Array.from(cart, ([id, quantity]) => `${id}:${quantity}`).join(",");

  return page(`
      <h1>Review your order</h1>
      ${sandbox ? "<p>Sandbox checkout. Use Square test payment details.</p>" : ""}
      <ul>${rows}</ul>
      <p>Merchandise subtotal ${money.format(subtotal / 100)}</p>
      ${promotionActive ? `<p>Holiday savings (${[cart.has("craftiva-trivet-set") ? "20% off trivet sets" : "", cart.has("craftiva-medal-display") ? "10% off medal displays" : ""].filter(Boolean).join("; ")}; through January 16, 2027) &minus;${money.format(discountFor(cart) / 100)}</p>` : ""}
      <p>Subtotal after discount <strong>${money.format((subtotal - discountFor(cart, promotionActive)) / 100)}</strong></p>
      ${error ? `<p role="alert">${error}</p>` : ""}
      <form action="/checkout" method="post">
        <input type="hidden" name="products" value="${selection}">
        <input type="hidden" name="checkout_key" value="${key}">
        <button class="button button--purchase" type="submit">Continue to Square</button>
      </form>`, error ? 502 : 200);
}

export function createCheckoutHandler(env, fetchSquare = fetch, now = Date.now) {
  const production = env.VERCEL_ENV === "production";
  const accessToken = production ? env.SQUARE_ACCESS_TOKEN : env.SQUARE_SANDBOX_ACCESS_TOKEN;
  const locationId = production ? env.SQUARE_LOCATION_ID : env.SQUARE_SANDBOX_LOCATION_ID;
  const catalogIds = {
    "craftiva-trivet-set": env.SQUARE_TRIVET_VARIATION_ID,
    "craftiva-medal-display": env.SQUARE_MEDAL_VARIATION_ID,
  };
  const apiOrigin = production ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
  const checkoutOrigin = production ? "https://square.link" : "https://sandbox.square.link";

  return async function checkout(request) {
    const url = new URL(request.url);
    const promotionActive = now() < promotionEndsAt;
    if (production && (
      env.SQUARE_LIVE_CHECKOUT_ENABLED !== "true" || !accessToken || !locationId ||
      !catalogIds["craftiva-trivet-set"] || !catalogIds["craftiva-medal-display"] ||
      catalogIds["craftiva-trivet-set"] === catalogIds["craftiva-medal-display"]
    )) {
      return page('<h1>Checkout unavailable</h1><p><a href="/">Return to Craftiva Studio</a></p>', 404);
    }

    if (request.method === "GET" || request.method === "HEAD") {
      const cart = parseProducts(url.searchParams.get("products"));
      const response = cart
        ? cartPage(cart, crypto.randomUUID(), !production, "", promotionActive)
        : page('<h1>No valid items to check out</h1><p>Return to the shop and select your items again.</p>', 400);
      return request.method === "HEAD" ? new Response(null, response) : response;
    }

    if (request.method !== "POST") {
      return page("<h1>Method not allowed</h1>", 405, { Allow: "GET, HEAD, POST" });
    }
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) {
      return page("<h1>Open checkout from the Craftiva shop</h1>", 403);
    }
    if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") {
      return page("<h1>Invalid checkout request</h1>", 415);
    }

    const fields = new URLSearchParams(await request.text());
    const cart = parseProducts(fields.get("products"));
    const key = fields.get("checkout_key");
    if (!cart || !key || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)) {
      return page("<h1>Invalid checkout request</h1><p>Return to the shop and select your items again.</p>", 400);
    }
    if (!accessToken || !locationId) {
      return page("<h1>Test checkout unavailable</h1><p>Square Sandbox has not been configured.</p>", 503);
    }

    const lineItems = Array.from(cart, ([id, quantity]) => {
      const { name, cents } = products.get(id);
      return {
        ...(production
          ? { catalog_object_id: catalogIds[id] }
          : { name, base_price_money: { amount: cents, currency: "USD" } }),
        quantity: String(quantity),
        ...(promotionActive ? { applied_discounts: [{ discount_uid: id }] } : {}),
      };
    });

    try {
      const response = await fetchSquare(`${apiOrigin}/v2/online-checkout/payment-links`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Square-Version": squareVersion,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          idempotency_key: key,
          order: {
            location_id: locationId,
            line_items: lineItems,
            discounts: promotionActive ? Array.from(cart.keys(), (id) => ({
              uid: id,
              scope: "LINE_ITEM",
              name: id === "craftiva-trivet-set" ? "20% off trivet sets" : "10% off medal displays",
              type: "FIXED_PERCENTAGE",
              percentage: String(discountPercent.get(id)),
            })) : [],
            ...(production ? { pricing_options: { auto_apply_taxes: false } } : {}),
          },
          checkout_options: { ask_for_shipping_address: true },
        }),
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      });
      if (!response.ok) throw new Error("Square rejected checkout");

      const result = await response.json();
      if (production) {
        const order = result.related_resources?.orders?.find(({ id }) => id === result.payment_link?.order_id);
        const chargedItems = order?.line_items;
        const expectedPrices = Array.from(cart, ([id, quantity]) => {
          const item = chargedItems?.find(({ catalog_object_id }) => catalog_object_id === catalogIds[id]);
          return item?.quantity === String(quantity) &&
            item.base_price_money?.currency === "USD" &&
            item.base_price_money?.amount === products.get(id).cents;
        });
        if (chargedItems?.length !== cart.size || !expectedPrices.every(Boolean) ||
          order.total_discount_money?.currency !== "USD" || order.total_discount_money?.amount !== discountFor(cart, promotionActive)) {
          return cartPage(cart, key, false, "We could not confirm the order prices in Square. Please contact support@craftiva.studio.", promotionActive);
        }
      }
      const checkoutUrl = new URL(result.payment_link?.url);
      if (checkoutUrl.origin !== checkoutOrigin || !checkoutUrl.pathname.startsWith("/u/")) {
        throw new Error("Unexpected Square checkout URL");
      }
      return new Response(null, {
        status: 303,
        headers: { Location: checkoutUrl.href, "Cache-Control": "no-store" },
      });
    } catch {
      return cartPage(cart, key, !production, "Square checkout is temporarily unavailable. Please try again.", promotionActive);
    }
  };
}

export default { fetch: createCheckoutHandler(process.env) };
