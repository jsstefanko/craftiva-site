const { SQUARE_ACCESS_TOKEN: token, SQUARE_LOCATION_ID: location } = process.env;
if (!token || !location) {
  console.error("Set SQUARE_ACCESS_TOKEN and SQUARE_LOCATION_ID before running this check.");
  process.exit(1);
}

function availableAtLocation(object) {
  if (object.is_deleted) return false;
  return object.present_at_all_locations === false
    ? (object.present_at_location_ids ?? []).includes(location)
    : !(object.absent_at_location_ids ?? []).includes(location);
}

let cursor;
let found = false;
do {
  const url = new URL("https://connect.squareup.com/v2/catalog/list");
  url.searchParams.set("types", "ITEM");
  if (cursor) url.searchParams.set("cursor", cursor);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, "Square-Version": "2026-11-18" },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  const result = await response.json();
  if (!response.ok) {
    const codes = result.errors?.map(({ code }) => code).join(", ") || "unknown error";
    console.error(`Square returned HTTP ${response.status} (${codes}).`);
    process.exit(1);
  }
  for (const item of result.objects ?? []) {
    const { name, variations, tax_ids: taxes, is_archived: archived } = item.item_data;
    if (!/trivet|medal/i.test(name)) continue;
    for (const variation of variations ?? []) {
      const data = variation.item_variation_data;
      const override = data.location_overrides?.find(({ location_id }) => location_id === location);
      const price = override?.price_money ?? data.price_money;
      const pricing = override?.pricing_type ?? data.pricing_type;
      found = true;
      console.log(JSON.stringify({
        item: name,
        variation: data.name,
        variationId: variation.id,
        price: pricing === "FIXED_PRICING" ? price : null,
        availableAtLocation: !archived && availableAtLocation(item) && availableAtLocation(variation) && !override?.sold_out,
        catalogTaxIds: taxes ?? [],
      }));
    }
  }
  cursor = result.cursor;
} while (cursor);

if (!found) {
  console.error("No catalog item names matched 'trivet' or 'medal'.");
  process.exitCode = 1;
}
