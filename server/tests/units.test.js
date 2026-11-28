// Kiểm thử các hàm tính toán thuần, không cần database
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isShopOpen } = require("../utils/shopHours");
const { quoteShipping, parseLocation } = require("../utils/geo");
const { canTransition } = require("../utils/orderStateMachine");

// 03:00 UTC = 10:00 giờ Việt Nam
const at = new Date("2026-01-01T03:00:00Z");

test("giờ mở cửa theo giờ Việt Nam", () => {
  assert.equal(isShopOpen({}, at), true);
  assert.equal(isShopOpen({ open_time: "08:00", close_time: "11:00" }, at), true);
  assert.equal(isShopOpen({ open_time: "11:00", close_time: "20:00" }, at), false);
  assert.equal(isShopOpen({ open_time: "18:00", close_time: "11:00" }, at), true, "bán qua đêm");
  assert.equal(isShopOpen({ open_time: "18:00", close_time: "02:00" }, at), false);
  assert.equal(isShopOpen({ is_paused: true }, at), false);
});

test("phí giao hàng", () => {
  const shop = { lat: 10.7769, lng: 106.7009 };
  assert.equal(quoteShipping(null, shop).shipping_fee, 15000);
  assert.equal(quoteShipping(shop, { lat: 10.78, lng: 106.7009 }).shipping_fee, 12000);
  assert.equal(quoteShipping(shop, { lat: 21.02, lng: 105.85 }).out_of_range, true);
  assert.equal(parseLocation({ lat: "999", lng: 0 }), null);
  assert.equal(parseLocation({ lat: "", lng: "" }), null);
});

test("trạng thái đơn", () => {
  assert.equal(canTransition("CONFIRMED", "PREPARING"), true);
  assert.equal(canTransition("COMPLETED", "PREPARING"), false);
  assert.equal(canTransition("REFUNDING", "REFUNDED"), true);
});
