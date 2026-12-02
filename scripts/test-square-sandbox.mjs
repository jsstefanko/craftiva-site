import assert from "node:assert/strict";
import { createCheckoutHandler } from "../api/checkout.mjs";

if (!process.env.SQUARE_SANDBOX_ACCESS_TOKEN || !process.env.SQUARE_SANDBOX_LOCATION_ID) {
  console.error("Set the Square Sandbox access token and location ID before running this check.");
  process.exit(1);
}

let squareResult;
const checkout = createCheckoutHandler(process.env, async (url, options) => {
  const response = await fetch(url, options);
  squareResult = await response.clone().json();
  if (!response.ok) {
    const codes = squareResult.errors?.map(({ code }) => code).join(", ") || "unknown error";
    console.error(`Square Sandbox returned HTTP ${response.status} (${codes}).`);
  }
  return response;
});

const cases = [
  ["Trivet", "craftiva-trivet-set:1", [["Magnetic Trivet Set: Leaf & Acorn", "1", 4495]], 500, 3995],
  ["Medal display", "craftiva-medal-display:1", [["Solid Wood Medal Hanger Display", "1", 4949]], 500, 4449],
  ["Mixed order", "craftiva-trivet-set:2,craftiva-medal-display:1", [
    ["Magnetic Trivet Set: Leaf & Acorn", "2", 4495],
    ["Solid Wood Medal Hanger Display", "1", 4949],
  ], 1500, 12439],
];

for (const [label, products, expected, discount, total] of cases) {
  const url = new URL("http://localhost/checkout");
  url.searchParams.set("products", products);
  url.searchParams.set("coupon", "SANDBOX-IGNORED");
  const review = await checkout(new Request(url));
  assert.equal(review.status, 200, `${label}: order review failed`);
  const html = await review.text();
  const body = new URLSearchParams({
    products: html.match(/name="products" value="([^"]+)"/)[1],
    checkout_key: html.match(/name="checkout_key" value="([^"]+)"/)[1],
  });

  squareResult = undefined;
  const result = await checkout(new Request(url, { method: "POST", body }));
  assert.equal(result.status, 303, `${label}: checkout link creation failed`);
  const link = result.headers.get("location");
  assert.equal(new URL(link).origin, "https://sandbox.square.link");
  const order = squareResult.related_resources?.orders?.find(({ id }) => id === squareResult.payment_link.order_id);
  assert.ok(order, `${label}: Square did not return the order`);
  assert.equal(order.location_id, process.env.SQUARE_SANDBOX_LOCATION_ID);
  assert.deepEqual(
    order.line_items.map((item) => [item.name, item.quantity, item.base_price_money.amount]).sort(),
    expected.sort(),
  );
  assert.equal(order.total_discount_money?.amount, discount);
  assert.equal(order.total_money?.amount, total);
  assert.equal(squareResult.payment_link.checkout_options?.ask_for_shipping_address, true);
  console.log(`PASS: ${label} (${link})`);
}
