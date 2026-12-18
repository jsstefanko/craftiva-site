import assert from 'node:assert/strict';
import { createCheckoutHandler } from '../api/checkout.mjs';

const cases = [
  ['craftiva-trivet-set:1', 899, 3596],
  ['craftiva-trivet-set:3', 2697, 10788],
  ['craftiva-medal-display:1', 495, 4454],
  ['craftiva-medal-display:2', 990, 8908],
  ['craftiva-medal-display:6', 2969, 26725],
  ['craftiva-trivet-set:2,craftiva-medal-display:1', 2293, 11646],
  ['craftiva-trivet-set:1,craftiva-trivet-set:1', 1798, 7192],
];
const prices = { 'craftiva-trivet-set': 4495, 'craftiva-medal-display': 4949 };
for (const production of [false, true]) {
  for (const [selection, expectedDiscount, expectedTotal] of cases) {
    const env = {
      VERCEL_ENV: production ? 'production' : 'preview',
      SQUARE_LIVE_CHECKOUT_ENABLED: 'true',
      SQUARE_ACCESS_TOKEN: 'test', SQUARE_LOCATION_ID: 'location',
      SQUARE_SANDBOX_ACCESS_TOKEN: 'test', SQUARE_SANDBOX_LOCATION_ID: 'location',
      SQUARE_TRIVET_VARIATION_ID: 'craftiva-trivet-set',
      SQUARE_MEDAL_VARIATION_ID: 'craftiva-medal-display',
    };
    let actualDiscount = 0;
    let subtotal = 0;
    const checkout = createCheckoutHandler(env, async (url, options) => {
      assert.equal(new URL(url).origin, production ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com');
      const { order } = JSON.parse(options.body);
      if (production) assert.equal(order.pricing_options.auto_apply_taxes, false);
      assert.equal(order.taxes, undefined);
      for (const item of order.line_items) {
        assert.equal(item.applied_discounts.length, 1);
        const id = item.applied_discounts[0].discount_uid;
        const discount = order.discounts.find(d => d.uid === id);
        assert.equal(discount.scope, 'LINE_ITEM');
        const quantity = Number(item.quantity);
        subtotal += prices[id] * quantity;
        assert.equal(discount.type, 'FIXED_PERCENTAGE');
        assert.equal(discount.percentage, id === 'craftiva-trivet-set' ? '20' : '10');
        actualDiscount += Math.round(prices[id] * quantity * Number(discount.percentage) / 100);
        item.base_price_money = { amount: prices[id], currency: 'USD' };
      }
      return Response.json({
        payment_link: { order_id: 'order', url: `https://${production ? '' : 'sandbox.'}square.link/u/test` },
        related_resources: { orders: [{ id: 'order', line_items: order.line_items,
          total_discount_money: { amount: actualDiscount, currency: 'USD' } }] },
      });
    }, () => Date.parse("2026-12-16T12:00:00-05:00"));
    const url = `https://craftiva.studio/checkout?products=${selection}`;
    const review = await checkout(new Request(url));
    const html = await review.text();
    assert.equal(review.status, 200);
    assert.ok(html.includes((expectedTotal / 100).toFixed(2)));
    assert.equal(html.includes('20% off trivet sets'), selection.includes('craftiva-trivet-set'));
    const body = new URLSearchParams({ products: selection,
      checkout_key: html.match(/name="checkout_key" value="([^"]+)"/)[1] });
    assert.equal((await checkout(new Request(url, { method: 'POST', body }))).status, 303);
    assert.equal(actualDiscount, expectedDiscount);
    assert.equal(subtotal - actualDiscount, expectedTotal);
  }
}
console.log('PASS: review totals and Square discount payloads for single, multiple, mixed, and duplicate selections in preview and production.');

for (const [timestamp, active] of [
  ['2027-01-16T23:59:59-05:00', true],
  ['2027-01-17T00:00:00-05:00', false],
]) {
  let payload;
  const checkout = createCheckoutHandler({ SQUARE_SANDBOX_ACCESS_TOKEN: 'test', SQUARE_SANDBOX_LOCATION_ID: 'test' },
    async (_url, options) => {
      payload = JSON.parse(options.body).order;
      return Response.json({ payment_link: { url: 'https://sandbox.square.link/u/test' } });
    }, () => Date.parse(timestamp));
  const review = await checkout(new Request('https://craftiva.studio/checkout?products=craftiva-medal-display:1'));
  const html = await review.text();
  assert.equal(html.includes('10% off medal displays'), active);
  assert.ok(html.includes(active ? '$44.54' : '$49.49'));
  const body = new URLSearchParams({ products: 'craftiva-medal-display:1', checkout_key: html.match(/name="checkout_key" value="([^"]+)"/)[1] });
  assert.equal((await checkout(new Request('https://craftiva.studio/checkout', { method: 'POST', body }))).status, 303);
  assert.equal(payload.discounts.length, active ? 1 : 0);
  assert.equal(Boolean(payload.line_items[0].applied_discounts), active);
}
console.log('PASS: discounts stop at midnight Eastern after January 16, 2027.');
