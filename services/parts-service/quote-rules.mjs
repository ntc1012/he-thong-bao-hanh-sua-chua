export function fail(code, status = 409) {
  throw Object.assign(new Error(code), { code, status });
}
export function priceQuote(items, discount = 0, tax = 0) {
  const result = {
    parts_total: 0,
    labor_total: 0,
    fee_total: 0,
    discount,
    tax,
    total: 0,
  };
  if (
    !Number.isSafeInteger(discount) ||
    discount < 0 ||
    !Number.isSafeInteger(tax) ||
    tax < 0 ||
    tax > 1e9
  )
    fail("INVALID_MONEY", 400);
  for (const item of items) {
    const key = { PART: "parts_total", LABOR: "labor_total", FEE: "fee_total" }[
      item.kind
    ];
    if (
      !key ||
      !Number.isSafeInteger(item.qty) ||
      item.qty < 1 ||
      item.qty > 1e6 ||
      !Number.isSafeInteger(item.price) ||
      item.price < 0 ||
      item.price > 1e9
    )
      fail("INVALID_ITEMS", 400);
    result[key] += item.qty * item.price;
  }
  const subtotal = result.parts_total + result.labor_total + result.fee_total;
  if (discount > subtotal || !Number.isSafeInteger(subtotal + tax))
    fail("INVALID_MONEY", 400);
  result.total = subtotal - discount + tax;
  return result;
}
export function decisionStatus(quote, status) {
  return quote.quote_type === "SUPPLEMENT" ? quote.resume_status : status;
}
