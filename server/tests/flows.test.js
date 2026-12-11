// Kiểm thử luồng nghiệp vụ qua API thật, trên database tạm. Chạy: npm test
const { startMongo, seed, sleep } = require("./helpers/testEnv");
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const crypto = require("crypto");
const mongoose = require("mongoose");
const app = require("../app");
const models = require("../models");
const { signToken } = require("../utils/jwt.util");
const { sortObject, createSecureHash } = require("../utils/vnpayHelpers");

let API = "";
let server;
let stopMongo;
let failures = [];

const ok = (name, cond, extra) => {
  if (!cond) failures.push(name + (extra !== undefined ? " :: " + JSON.stringify(extra).slice(0, 300) : ""));
};

before(async () => {
  stopMongo = await startMongo();
  seed();
  await mongoose.connect(process.env.MONGODB_URI);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  API = `http://127.0.0.1:${server.address().port}/api`;
}, { timeout: 180000 });

after(async () => {
  server?.closeAllConnections();
  server?.close();
  await mongoose.disconnect();
  await stopMongo?.();
});

const call = async (method, url, token, body, raw) => {
  const res = await fetch(API + url, {
    method,
    redirect: "manual",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: raw || (body ? JSON.stringify(body) : undefined),
  });
  let data = null;
  try { data = await res.json(); } catch { /* redirect or empty */ }
  return { s: res.status, d: data, location: res.headers.get("location") };
};

test("luồng nghiệp vụ", { timeout: 180000 }, async (t) => {
  const group = (name, fn) =>
    t.test(name, async () => {
      failures = [];
      await fn();
      assert.deepEqual(failures, []);
    });
  const { User, Shop, Product, ProductVariant, CartItem, Cart, Voucher, Order, ShopOrder, Shipment } = models;

  const tok = async (email) => {
    const u = await User.findOne({ email });
    return { id: String(u._id), t: signToken({ id: u._id, role: u.role }) };
  };
  const admin = await tok("admin@foodgo.vn");
  const buyer = await tok("buyer1@foodgo.vn");
  const buyer2 = await tok("buyer2@foodgo.vn");
  const seller1 = await tok("seller1@foodgo.vn");
  const seller2 = await tok("seller2@foodgo.vn");
  const shipper = await tok("shipper1@foodgo.vn");
  const shipper2 = await tok("shipper2@foodgo.vn");

  const shopA = await Shop.findOne({ user_id: seller1.id });
  const shopB = await Shop.findOne({ user_id: seller2.id });
  const variantsOf = async (shop) => {
    const ps = await Product.find({ shop_id: shop._id }).sort({ _id: 1 });
    const vs = await ProductVariant.find({ product_id: { $in: ps.map((p) => p._id) } }).sort({ _id: 1 });
    return { ps, vs };
  };
  // Seeded demo shops now carry coordinates; the flat-fee checks need shops without them
  await Shop.updateMany({}, { $unset: { latitude: 1, longitude: 1 } });
  const A = await variantsOf(shopA);
  const B = await variantsOf(shopB);

  const clearCart = async (uid) => {
    const c = await Cart.findOne({ user_id: uid });
    if (c) await CartItem.deleteMany({ cart_id: c._id });
  };
  const add = (who, v, q = 1, note) => call("POST", "/cart/items", who.t, { variant_id: String(v._id), quantity: q, ...(note ? { note } : {}) });
  const addr = { recipient_name: "Khách Thử", recipient_phone: "0900000000", shipping_address: "1 Lê Lợi, Quận 1, TP. Hồ Chí Minh" };

  await group("public", async () => {
    ok("health", (await call("GET", "/health")).s === 200);
    const shops = await call("GET", "/shops");
    ok("list shops", shops.s === 200 && shops.d.shops.length === 10);
    ok("shops expose min_price", typeof shops.d.shops[0].min_price === "number");
    const byDish = await call("GET", "/shops?search=" + encodeURIComponent("Phở bò tái"));
    ok("search by dish name finds shop", byDish.d.shops?.length >= 1, byDish.d.total);
    const combo = await call("GET", "/shops?city=" + encodeURIComponent("TP. Hồ Chí Minh") + "&search=zzzzzz");
    ok("search + city combine", combo.d.shops?.length === 0, combo.d.total);
    ok("bad shop id -> 400/404", [400, 404].includes((await call("GET", "/shops/abc")).s));
    ok("bad product id -> 400/404", [400, 404].includes((await call("GET", "/products/abc")).s));
    ok("product detail", (await call("GET", `/products/${A.ps[0]._id}`)).s === 200);
    ok("categories", (await call("GET", "/categories")).s === 200);
    ok("banners", (await call("GET", "/banners/public")).s === 200);
    ok("unknown route 404", (await call("GET", "/nope")).s === 404);
  });

  await group("auth", async () => {
    const r = await call("POST", "/auth/register", null, { name: "Người Mới", email: "new@test.vn", password: "secret123", role: "buyer", phone: "0911111111" });
    ok("register", r.s === 201, r.d);
    ok("register admin rejected", (await call("POST", "/auth/register", null, { name: "x", email: "x@test.vn", password: "secret123", role: "admin" })).s === 400);
    ok("login", (await call("POST", "/auth/login", null, { email: "new@test.vn", password: "secret123" })).s === 200);
    ok("wrong password", (await call("POST", "/auth/login", null, { email: "new@test.vn", password: "nope" })).s === 401);
    let last;
    for (let i = 0; i < 14; i++) last = await call("POST", "/auth/login", null, { email: "new@test.vn", password: "secret123" });
    ok("successful logins are not rate limited", last.s === 200, last.s);
    ok("me", (await call("GET", "/auth/me", buyer.t)).s === 200);
    ok("no token 401", (await call("GET", "/cart")).s === 401);
    ok("role guard 403", (await call("GET", "/admin/stats", buyer.t)).s === 403);
  });

  await group("demo login", async () => {
    delete process.env.DEMO_LOGIN_ENABLED;
    ok("demo off: status", (await call("GET", "/auth/demo-status")).d?.enabled === false);
    ok("demo off: login 404", (await call("POST", "/auth/demo-login", null, { role: "buyer" })).s === 404);

    process.env.DEMO_LOGIN_ENABLED = "true";
    try {
      ok("demo on: status", (await call("GET", "/auth/demo-status")).d?.enabled === true);
      for (const role of ["buyer", "seller", "shipper"]) {
        const r = await call("POST", "/auth/demo-login", null, { role });
        ok(`demo ${role}: 200 and right role`, r.s === 200 && r.d?.user?.role === role && !!r.d?.token, r.d);
        ok(`demo ${role}: token works`, (await call("GET", "/auth/me", r.d?.token)).s === 200);
        ok(`demo ${role}: no password hash leaked`, r.d?.user && r.d.user.password_hash === undefined);
      }
      ok("demo admin rejected", (await call("POST", "/auth/demo-login", null, { role: "admin" })).s === 400);
      ok("demo missing role rejected", (await call("POST", "/auth/demo-login", null, {})).s === 400);
    } finally {
      delete process.env.DEMO_LOGIN_ENABLED;
    }
  });

  await group("single-shop", async () => {
    await clearCart(buyer.id);
    await add(buyer, A.vs[0]); await add(buyer, A.vs[2]); await add(buyer, B.vs[0]);
    const cart = (await call("GET", "/cart", buyer.t)).d;
    const ids = (shop) => cart.items.filter((i) => String(i.shop.id) === String(shop._id)).map((i) => i.item_id);
    const noShop = await call("GET", "/cart/checkout-preview", buyer.t);
    ok("preview of mixed cart lists shops to choose", noShop.s === 200 && noShop.d.shopOrders.length === 2 && noShop.d.requires_shop_choice === true, noShop);
    const mixed = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD" });
    ok("checkout of mixed cart without shop rejected", mixed.s === 400, mixed.s);
    const mixedIds = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", item_ids: [ids(shopA)[0], ids(shopB)[0]] });
    ok("checkout with items of two shops rejected", mixedIds.s === 400, mixedIds.s);
    const cross = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopA._id), item_ids: [ids(shopB)[0]] });
    ok("items not belonging to shop_id rejected", cross.s >= 400, cross.s);
    const one = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopA._id), item_ids: [ids(shopA)[0]] });
    ok("checkout only selected item", one.s === 201 && one.d.shopOrders[0].items.length === 1, one.d);
    const after = (await call("GET", "/cart", buyer.t)).d;
    ok("unselected items stay in cart", after.items.length === 2, after.items?.length);
    ok("one order has one shop order", one.d.shopOrders?.length === 1);
  });

  await group("validation", async () => {
    await clearCart(buyer.id);
    await add(buyer, A.vs[0]);
    ok("missing address rejected", (await call("POST", "/orders/checkout", buyer.t, { payment_method: "COD", shop_id: String(shopA._id) })).s === 400);
    await add(buyer, A.vs[0]).catch(() => {});
    ok("bad payment method -> 400", (await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "BITCOIN", shop_id: String(shopA._id) })).s === 400);
    await clearCart(buyer.id);
    ok("quantity above stock rejected", (await add(buyer, A.vs[4], 100000)).s === 409);
    const a = await add(buyer, A.vs[4], 1);
    ok("update above stock rejected", (await call("PATCH", `/cart/items/${a.d.item._id}`, buyer.t, { quantity: 100000 })).s === 409);
    await add(buyer, A.vs[4], "2");
    const c = (await call("GET", "/cart", buyer.t)).d;
    ok("string quantity adds numerically", c.items[0].quantity === 3, c.items[0].quantity);
    await Product.updateOne({ _id: A.ps[5]._id }, { is_active: false });
    ok("hidden product cannot be added", (await add(buyer, A.vs[10])).s >= 400);
    await Product.updateOne({ _id: A.ps[2]._id }, { is_active: false });
    const c2 = (await call("GET", "/cart", buyer.t)).d;
    ok("cart flags unavailable items", c2.items.some((i) => i.is_available === false));
    const co = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopA._id) });
    ok("cannot order a product hidden after adding", co.s === 409, co.s);
    await Product.updateMany({ _id: { $in: [A.ps[5]._id, A.ps[2]._id] } }, { is_active: true });
  });

  let codOrder, codShopOrder, codShipment;
  await group("cod-flow", async () => {
    await clearCart(buyer.id);
    const before = (await ProductVariant.findById(A.vs[0]._id)).stock;
    await add(buyer, A.vs[0], 2, "Không hành");
    const r = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopA._id), delivery_note: "Gọi trước" });
    ok("checkout COD", r.s === 201, r.d);
    codOrder = r.d.order; codShopOrder = r.d.shopOrders[0];
    ok("delivery note saved", codShopOrder.delivery_note === "Gọi trước", codShopOrder.delivery_note);
    ok("item note saved", codShopOrder.items[0].note === "Không hành", codShopOrder.items[0].note);
    ok("stock deducted", (await ProductVariant.findById(A.vs[0]._id)).stock === before - 2);

    const av = await call("GET", "/shipments/available?limit=100", shipper.t);
    const s = av.d.shipments.find((x) => String(x.shop_order?.id) === codShopOrder._id);
    ok("shipment visible to shipper", !!s);
    codShipment = s.shipment_id;
    ok("recipient from order, not account", s.shop_order.recipient_name === "Khách Thử", s.shop_order.recipient_name);
    ok("phone masked before claim", s.shop_order.recipient_phone !== "0900000000", s.shop_order.recipient_phone);
    ok("note visible to shipper", s.shop_order.delivery_note === "Gọi trước");
    ok("claim", (await call("PATCH", `/shipments/${codShipment}/claim`, shipper.t)).s === 200);
    ok("second claim 409", (await call("PATCH", `/shipments/${codShipment}/claim`, shipper2.t)).s === 409);
    const mine = (await call("GET", "/shipments/assigned?limit=100", shipper.t)).d.shipments.find((x) => x.shipment_id === codShipment);
    ok("phone visible after claim", mine.shop_order.recipient_phone === "0900000000");
    ok("pickup before shop handover blocked", (await call("PATCH", `/shipments/${codShipment}/pickup`, shipper.t)).s === 400);
    ok("other shipper cannot pickup", (await call("PATCH", `/shipments/${codShipment}/pickup`, shipper2.t)).s === 404);
    ok("other seller cannot prepare", (await call("PATCH", `/shop-orders/${codShopOrder._id}/prepare`, seller2.t)).s >= 400);
    ok("prepare", (await call("PATCH", `/shop-orders/${codShopOrder._id}/prepare`, seller1.t)).s === 200);
    ok("release before handover", (await call("PATCH", `/shipments/${codShipment}/release`, shipper.t)).s === 200);
    ok("cannot hand over without shipper", (await call("PATCH", `/shop-orders/${codShopOrder._id}/hand-to-shipper`, seller1.t)).s === 400);
    ok("shop marks food ready", (await call("PATCH", `/shop-orders/${codShopOrder._id}/ready`, seller1.t)).s === 200);
    ok("other seller cannot mark ready", (await call("PATCH", `/shop-orders/${codShopOrder._id}/ready`, seller2.t)).s === 404);
    const ready = (await call("GET", "/shipments/available?limit=100", shipper2.t)).d.shipments.find((x) => x.shipment_id === codShipment);
    ok("released order is available again and shows ready", !!ready?.shop_order.ready_at, ready);
    ok("claim again", (await call("PATCH", `/shipments/${codShipment}/claim`, shipper.t)).s === 200);
    const sellerView = (await call("GET", "/shop-orders?limit=500", seller1.t)).d.shopOrders.find((x) => x._id === codShopOrder._id);
    ok("seller sees assigned shipper", sellerView.shipment_status === "ASSIGNED" && !!sellerView.shipper?.name, sellerView);
    ok("buyer cannot cancel while preparing", (await call("PATCH", `/orders/${codOrder._id}/cancel`, buyer.t)).s === 400);
    ok("handover", (await call("PATCH", `/shop-orders/${codShopOrder._id}/hand-to-shipper`, seller1.t)).s === 200);
    ok("cannot release after handover", (await call("PATCH", `/shipments/${codShipment}/release`, shipper.t)).s === 400);
    ok("pickup", (await call("PATCH", `/shipments/${codShipment}/pickup`, shipper.t)).s === 200);
    const loc = await call("PATCH", `/shipments/${codShipment}/location`, shipper.t, { lat: 10.78, lng: 106.69 });
    ok("shipper sends location", loc.s === 200, loc);
    ok("invalid location rejected", (await call("PATCH", `/shipments/${codShipment}/location`, shipper.t, { lat: 999, lng: 0 })).s === 400);
    ok("other shipper cannot send location", (await call("PATCH", `/shipments/${codShipment}/location`, shipper2.t, { lat: 10, lng: 106 })).s >= 400);
    const det = (await call("GET", `/orders/${codOrder._id}`, buyer.t)).d;
    ok("buyer sees shipper + location", det.shopOrders[0].shipment?.location?.lat === 10.78 && !!det.shopOrders[0].shipment.shipper?.name, det.shopOrders[0].shipment);
    ok("buyer sees shop info", !!det.shopOrders[0].shop?.name);
    ok("other buyer cannot read order", (await call("GET", `/orders/${codOrder._id}`, buyer2.t)).s === 404);
    ok("deliver", (await call("PATCH", `/shipments/${codShipment}/deliver`, shipper.t)).s === 200);
    const done = (await call("GET", `/orders/${codOrder._id}`, buyer.t)).d;
    ok("order completed + paid", done.order.status === "COMPLETED" && done.order.payment_status === "PAID", done.order);

    const item = done.shopOrders[0].items[0];
    ok("food review", (await call("POST", "/reviews", buyer.t, { order_item_id: item._id, rating: 5, comment: "ngon" })).s === 201);
    ok("duplicate review 409", (await call("POST", "/reviews", buyer.t, { order_item_id: item._id, rating: 5 })).s === 409);
    ok("other buyer cannot review shipper", (await call("POST", "/reviews/shipper", buyer2.t, { shop_order_id: codShopOrder._id, rating: 1 })).s === 403);
    ok("shipper review", (await call("POST", "/reviews/shipper", buyer.t, { shop_order_id: codShopOrder._id, rating: 5 })).s === 201);
    ok("bad shipper rating -> 400", (await call("POST", "/reviews/shipper", buyer2.t, { shop_order_id: codShopOrder._id, rating: 99 })).s < 500);
    ok("reorder", (await call("POST", `/orders/${codOrder._id}/reorder`, buyer.t)).s === 200);

    const img = "data:image/jpeg;base64," + "A".repeat(600 * 1024);
    const rep = await call("POST", "/reports", buyer.t, { shop_order_id: codShopOrder._id, target_type: "shop", reason: "Sai món", images: [img] });
    ok("complaint with photo", rep.s === 201, rep.s);
    const list = await call("GET", "/reports?status=OPEN", admin.t);
    const row = list.d.reports.find((x) => x._id === rep.d.report?._id);
    ok("admin sees complaint", !!row && row.images.length === 1 && !!row.order_status);
    ok("resolve", (await call("PATCH", `/reports/${row?._id}/resolve`, admin.t, { resolution_note: "ok" })).s === 200);
    ok("admin refunding", (await call("PATCH", `/admin/shop-orders/${codShopOrder._id}/refunding`, admin.t)).s === 200);
    ok("admin refunded", (await call("PATCH", `/admin/shop-orders/${codShopOrder._id}/refunded`, admin.t, { note: "đã hoàn" })).s === 200);
  });

  await group("cancel", async () => {
    await clearCart(buyer.id);
    const before = (await ProductVariant.findById(A.vs[6]._id)).stock;
    await add(buyer, A.vs[6], 3);
    const r = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopA._id) });
    const [x, y] = await Promise.all([
      call("PATCH", `/orders/${r.d.order._id}/cancel`, buyer.t),
      call("PATCH", `/orders/${r.d.order._id}/cancel`, buyer.t),
    ]);
    ok("double cancel only succeeds once", [x.s, y.s].filter((s) => s === 200).length === 1, [x.s, y.s]);
    ok("stock restored exactly once", (await ProductVariant.findById(A.vs[6]._id)).stock === before, (await ProductVariant.findById(A.vs[6]._id)).stock - before);
    ok("shipment cancelled", (await Shipment.findOne({ shop_order_id: r.d.shopOrders[0]._id })).status === "CANCELLED");
  });

  const signReturn = (txnRef, amount, code = "00") => {
    const p = { vnp_TxnRef: txnRef, vnp_ResponseCode: code, vnp_Amount: String(amount * 100), vnp_TmnCode: "T" };
    p.vnp_SecureHash = createSecureHash(sortObject(p), process.env.VNPAY_HASH_SECRET);
    return new URLSearchParams(p).toString();
  };
  const vnpOrder = async () => {
    await clearCart(buyer.id);
    await add(buyer, A.vs[8], 1);
    const r = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "VNPAY", shop_id: String(shopA._id) });
    const pay = await call("POST", "/payments/create", buyer.t, { order_id: r.d.order._id });
    const ref = new URL(pay.d.paymentUrl).searchParams.get("vnp_TxnRef");
    return { order: r.d.order, shopOrder: r.d.shopOrders[0], ref, url: pay.d.paymentUrl };
  };

  await group("vnpay", async () => {
    const o = await vnpOrder();
    ok("payment url signed", o.url.includes("vnp_SecureHash"));
    const d = new URL(o.url).searchParams.get("vnp_CreateDate");
    const vn = new Date(Date.now() + 7 * 3600e3).toISOString().replace(/\D/g, "").slice(0, 10);
    ok("create date is GMT+7", d.startsWith(vn), [d, vn]);
    ok("seller cannot confirm unpaid", (await call("PATCH", `/shop-orders/${o.shopOrder._id}/confirm`, seller1.t)).s === 400);
    await call("GET", "/payments/vnpay/return?" + signReturn(o.ref, 1));
    ok("wrong amount is not accepted", (await Order.findById(o.order._id)).payment_status !== "PAID");
    const o2 = await vnpOrder();
    await call("GET", "/payments/vnpay/return?" + signReturn(o2.ref, o2.order.total_amount) + "x");
    ok("tampered signature ignored", (await Order.findById(o2.order._id)).payment_status !== "PAID");
    const ret = await call("GET", "/payments/vnpay/return?" + signReturn(o2.ref, o2.order.total_amount));
    ok("successful return redirects", ret.s === 302 && ret.location.includes("status=SUCCESS"), ret.location);
    ok("order paid", (await Order.findById(o2.order._id)).payment_status === "PAID");
    ok("shipment created", !!(await Shipment.findOne({ shop_order_id: o2.shopOrder._id })));
    const cancel = await call("PATCH", `/shop-orders/${o2.shopOrder._id}/cancel`, seller1.t, { reason: "Hết món" });
    ok("shop cancels paid order", cancel.s === 200, cancel.d);
    const so = await ShopOrder.findById(o2.shopOrder._id);
    ok("paid cancelled order is queued for refund", so.status === "REFUNDING", so.status);
    ok("admin completes refund", (await call("PATCH", `/admin/shop-orders/${o2.shopOrder._id}/refunded`, admin.t, { note: "hoàn" })).s === 200);
  });

  await group("voucher", async () => {
    const base = { discount_type: "FIXED", discount_value: 5000, valid_from: new Date(Date.now() - 1e6), valid_to: new Date(Date.now() + 1e8) };
    ok("create shop voucher", (await call("POST", "/vouchers", admin.t, { ...base, code: "SHOPA", shop_id: String(shopA._id) })).s === 201);
    ok("percent > 100 rejected", (await call("POST", "/vouchers", admin.t, { ...base, code: "BAD1", discount_type: "PERCENT", discount_value: 500 })).s === 400);
    ok("end before start rejected", (await call("POST", "/vouchers", admin.t, { ...base, code: "BAD2", valid_to: new Date(Date.now() - 1e8) })).s === 400);
    ok("shop voucher without shop rejected", (await call("POST", "/vouchers/apply", null, { code: "SHOPA", order_subtotal: 100000 })).s === 400);
    ok("shop voucher other shop rejected", (await call("POST", "/vouchers/apply", null, { code: "SHOPA", order_subtotal: 100000, shop_id: String(shopB._id) })).s === 400);
    ok("shop voucher right shop", (await call("POST", "/vouchers/apply", null, { code: "SHOPA", order_subtotal: 100000, shop_id: String(shopA._id) })).s === 200);
    const pub = await call("GET", `/vouchers/public?shop_id=${shopA._id}`);
    ok("public list includes shop voucher", pub.d.vouchers.some((v) => v.code === "SHOPA"));
    await Voucher.create({ ...base, code: "OLDONE", valid_to: new Date(Date.now() - 1000) });
    const bot = await call("POST", "/chatbot/message", null, { message: "khuyến mãi" });
    ok("chatbot hides expired voucher", !bot.d.reply.includes("OLDONE"));
    const multi = await call("POST", "/chatbot/message", null, { message: "đặt nhiều quán được không" });
    ok("chatbot explains single-shop rule", /1 quán|một quán/i.test(multi.d.reply), multi.d.reply);
  });

  await group("address", async () => {
    const base = { recipient_name: "A", recipient_phone: "0900000000", city: "TP. Hồ Chí Minh", district: "Quận 1", ward: "Phường Bến Nghé", street: "Lê Lợi", house_number: "1" };
    const r = await call("POST", "/addresses", buyer.t, { ...base, label: "Ký túc xá", latitude: 10.77, longitude: 106.70 });
    ok("custom label", r.s === 201, r.d);
    const u = await call("PATCH", `/addresses/${r.d.address?._id}`, buyer.t, { user_id: buyer2.id, house_number: "9" });
    ok("cannot reassign owner", u.s === 200 && String(u.d.address.user_id) === buyer.id, u.d);
    ok("missing fields -> 400", (await call("POST", "/addresses", buyer.t, { label: "Nhà" })).s === 400);
  });

  await group("map-fee", async () => {
    await Shop.updateOne({ _id: shopB._id }, { latitude: 10.7769, longitude: 106.7009 });
    await clearCart(buyer.id);
    await add(buyer, B.vs[0]);
    const flat = await call("GET", `/cart/checkout-preview?shop_id=${shopB._id}`, buyer.t);
    ok("flat fee without coordinates", flat.d.shopOrders[0].shipping_fee === 15000, flat.d);
    const near = await call("GET", `/cart/checkout-preview?shop_id=${shopB._id}&lat=10.7800&lng=106.7009`, buyer.t);
    ok("near fee = 12000", near.d.shopOrders[0].shipping_fee === 12000, near.d.shopOrders?.[0]);
    const far = await call("GET", `/cart/checkout-preview?shop_id=${shopB._id}&lat=10.8300&lng=106.7009`, buyer.t);
    ok("farther costs more", far.d.shopOrders[0].shipping_fee > 12000 && far.d.shopOrders[0].distance_km > 5, far.d.shopOrders?.[0]);
    const tooFar = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopB._id), delivery_location: { lat: 21.02, lng: 105.85 } });
    ok("out of delivery range rejected", tooFar.s === 400, tooFar.s);
    const o = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopB._id), delivery_location: { lat: 10.83, lng: 106.7009 } });
    ok("order stores distance fee", o.s === 201 && o.d.order.shipping_fee === far.d.shopOrders[0].shipping_fee, o.d.order);
  });

  await group("seller-multishop", async () => {
    const c = await call("POST", "/shops", seller1.t, { name: "Quán Hai", address: "2 Hai Bà Trưng", latitude: 10.78, longitude: 106.70 });
    ok("create second shop", c.s === 201 && c.d.shop.latitude === 10.78, c.d);
    const id = c.d.shop._id;
    ok("admin approve", (await call("PATCH", `/admin/shops/${id}/approve`, admin.t, { status: "approved" })).s === 200);
    const cat = A.ps[0].category_id;
    const p = await call("POST", `/products?shop_id=${id}`, seller1.t, { name: "Món quán hai", category_id: String(cat), variants: [{ name: "Thường", price: 20000, stock: 5 }] });
    ok("create product in chosen shop", p.s === 201 && p.d.product.shop_id === id, p.d);
    ok("negative price -> 400", (await call("POST", `/products?shop_id=${id}`, seller1.t, { name: "x", category_id: String(cat), variants: [{ name: "a", price: -1, stock: 1 }] })).s === 400);
    const pid = p.d.product._id, vid = p.d.variants[0]._id;
    const e = await call("PATCH", `/products/${pid}`, seller1.t, { variants: [{ _id: vid, name: "Thường", price: 25000, stock: 50 }, { name: "Lớn", price: 35000, stock: 10 }] });
    ok("edit variants", e.s === 200, e.d);
    const own = await call("GET", `/products/me/own/${pid}`, seller1.t);
    ok("seller reads own product", own.s === 200 && own.d.variants.length === 2 && own.d.variants.find((v) => v._id === vid).stock === 50, own.d);
    ok("other seller cannot read it", (await call("GET", `/products/me/own/${pid}`, seller2.t)).s === 404);
    ok("other seller cannot edit it", (await call("PATCH", `/products/${pid}`, seller2.t, { name: "hack" })).s === 404);
    ok("hide", (await call("DELETE", `/products/${pid}`, seller1.t)).s === 200);
    ok("unhide", (await call("PATCH", `/products/${pid}`, seller1.t, { is_active: true })).s === 200);
    await clearCart(buyer.id);
    await call("POST", "/cart/items", buyer.t, { variant_id: vid, quantity: 1 });
    const o = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: id });
    ok("order from second shop", o.s === 201, o.d);
    const list = await call("GET", `/shop-orders?shop_id=${id}`, seller1.t);
    ok("list orders of second shop", list.d.shopOrders.length === 1);
    const all = await call("GET", "/shop-orders?limit=500", seller1.t);
    ok("unfiltered list covers all shops", all.d.shopOrders.some((s) => s.shop_id === id) && all.d.shopOrders.some((s) => s.shop_id === String(shopA._id)));
    ok("prepare order of second shop", (await call("PATCH", `/shop-orders/${o.d.shopOrders?.[0]._id}/prepare`, seller1.t)).s === 200);
  });

  await group("app-compat", async () => {
    await Order.insertMany(Array.from({ length: 25 }, () => ({ user_id: buyer2.id, total_amount: 1000, status: "CANCELLED" })));
    const all = await call("GET", "/orders", buyer2.t);
    ok("order history without limit is not cut at 10", all.d.orders.length >= 26, all.d.orders?.length);
    ok("admin legacy broadcast still works", (await call("POST", "/messages", admin.t, { target_role: "seller", text: "thông báo" })).s === 201);
  });

  const place = async (shopId, variantId, method = "COD", who = buyer) => {
    await clearCart(who.id);
    await call("POST", "/cart/items", who.t, { variant_id: String(variantId), quantity: 1 });
    return call("POST", "/orders/checkout", who.t, { ...addr, payment_method: method, shop_id: String(shopId) });
  };
  const until = async (check, ms = 4000) => {
    for (let waited = 0; waited < ms; waited += 100) {
      const value = await check();
      if (value) return value;
      await sleep(100);
    }
    return null;
  };

  await group("đăng ký dùng ngay", async () => {
    const r = await call("POST", "/auth/register", null, { name: "Khách Mới", email: "khachmoi@test.vn", password: "secret123", role: "buyer", phone: "0911111111" });
    ok("verified at once", r.d.user?.is_verified === true, r.d);
    const o = await place(shopA._id, A.vs[14]._id, "COD", { id: r.d.user.id, t: r.d.token });
    ok("new account can order immediately", o.s === 201, o.d);
    ok("no verification token stored", !(await User.findOne({ email: "khachmoi@test.vn" })).verification_token);
  });

  await group("duyệt và giới hạn tài xế", async () => {
    await Shipment.updateMany({ status: { $in: ["ASSIGNED", "HANDED_TO_SHIPPER"] } }, { status: "DELIVERED" });
    const r = await call("POST", "/auth/register", null, { name: "Tài Xế Mới", email: "taixemoi@test.vn", password: "secret123", role: "shipper", phone: "0922222222" });
    ok("new shipper pending", r.d.user?.shipper_status === "pending", r.d.user);
    const rookie = { id: r.d.user.id, t: r.d.token };
    const list = await call("GET", "/shipments/available", rookie.t);
    ok("pending shipper sees nothing", list.d.shipments.length === 0 && !!list.d.blocked_reason, list.d);

    const orders = [];
    for (const v of [16, 17, 18, 19]) orders.push(await place(shopA._id, A.vs[v]._id));
    const ids = [];
    for (const o of orders) ids.push(String((await Shipment.findOne({ shop_order_id: o.d.shopOrders[0]._id }))._id));
    ok("pending shipper cannot claim", (await call("PATCH", `/shipments/${ids[0]}/claim`, rookie.t)).s === 403);
    ok("buyer cannot manage shippers", (await call("GET", "/admin/shippers", buyer.t)).s === 403);
    const pending = await call("GET", "/admin/shippers?status=pending", admin.t);
    ok("admin sees pending shipper", pending.d.shippers.some((x) => x._id === rookie.id), pending.d);
    ok("approve", (await call("PATCH", `/admin/shippers/${rookie.id}`, admin.t, { status: "approved" })).s === 200);
    const results = await Promise.all(ids.map((id) => call("PATCH", `/shipments/${id}/claim`, rookie.t)));
    ok("at most 3 claims even when concurrent", results.filter((x) => x.s === 200).length === 3, results.map((x) => [x.s, x.d?.message]));
    ok("suspend releases orders", (await call("PATCH", `/admin/shippers/${rookie.id}`, admin.t, { status: "suspended" })).d.shipper.released === 3);
    ok("suspended cannot claim", (await call("PATCH", `/shipments/${ids[0]}/claim`, rookie.t)).s === 403);
    ok("old shipper accounts stay approved", (await call("GET", "/shipments/available", shipper2.t)).d.blocked_reason === null);
  });

  await group("giờ mở cửa", async () => {
    const hhmm = (offset) => new Date(Date.now() + (7 + offset) * 3600e3).toISOString().slice(11, 16);
    const patch = (body) => call("PATCH", `/shops/me/own?shop_id=${shopA._id}`, seller1.t, body);
    ok("bad time rejected", (await patch({ open_time: "25:00", close_time: "10:00" })).s === 400);
    ok("only one time rejected", (await patch({ open_time: "08:00", close_time: "" })).s === 400);
    ok("set closed hours", (await patch({ open_time: hhmm(2), close_time: hhmm(3) })).s === 200);
    const pub = await call("GET", `/shops/${shopA._id}`);
    ok("public shop shows closed", pub.d.shop.is_open === false, pub.d.shop);
    const closed = await place(shopA._id, A.vs[1]._id);
    ok("cannot order while closed", closed.s === 409, closed.d);
    await patch({ open_time: hhmm(-2), close_time: hhmm(2) });
    ok("order inside hours", (await place(shopA._id, A.vs[1]._id)).s === 201);
    await patch({ is_paused: "true" });
    ok("paused shop rejects orders", (await place(shopA._id, A.vs[1]._id)).s === 409);
    await patch({ is_paused: "false", open_time: "", close_time: "" });
    ok("reopened", (await call("GET", `/shops/${shopA._id}`)).d.shop.is_open === true);
  });

  await group("voucher và banner", async () => {
    const v = (await call("GET", "/vouchers", admin.t)).d.vouchers.find((x) => x.code === "SHOPA");
    const edit = await call("PATCH", `/vouchers/${v._id}`, admin.t, { discount_value: 7000 });
    ok("edit voucher", edit.s === 200 && edit.d.voucher.discount_value === 7000, edit.d);
    ok("invalid edit rejected", (await call("PATCH", `/vouchers/${v._id}`, admin.t, { discount_value: -1 })).s === 400);
    ok("deactivate", (await call("PATCH", `/vouchers/${v._id}`, admin.t, { is_active: false })).d.voucher.is_active === false);
    ok("inactive voucher unusable", (await call("POST", "/vouchers/apply", null, { code: "SHOPA", order_subtotal: 100000, shop_id: String(shopA._id) })).s === 404);
    ok("buyer cannot edit", (await call("PATCH", `/vouchers/${v._id}`, buyer.t, { is_active: true })).s === 403);
    const banner = (await call("GET", "/banners", admin.t)).d.banners[0];
    ok("banner bad dates rejected", (await call("PATCH", `/banners/${banner._id}`, admin.t, { start_date: "2030-01-02", end_date: "2030-01-01" })).s === 400);
    ok("schedule banner in future", (await call("PATCH", `/banners/${banner._id}`, admin.t, { start_date: "2099-01-01", end_date: "" })).s === 200);
    const shown = (await call("GET", "/banners/public")).d.banners;
    ok("future banner hidden", !shown.some((b) => b._id === banner._id), shown);
  });

  await group("thời gian thực và thông báo", async () => {
    const controller = new AbortController();
    const stream = await fetch(API + "/events", { headers: { Authorization: `Bearer ${seller1.t}` }, signal: controller.signal });
    ok("event stream opens", stream.status === 200 && stream.headers.get("content-type").startsWith("text/event-stream"));
    let received = "";
    const reader = stream.body.getReader();
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          received += Buffer.from(value).toString();
        }
      } catch { /* aborted */ }
    })();
    await call("PATCH", "/notifications/read-all", seller1.t);
    const o = await place(shopA._id, A.vs[3]._id);
    ok("seller gets order event", await until(() => received.includes("event: order") && received.includes(o.d.shopOrders[0]._id)), received);
    ok("seller gets notification event", await until(() => received.includes("event: notification")));
    const n = await until(async () => {
      const r = (await call("GET", "/notifications", seller1.t)).d;
      return r.unread >= 1 ? r : null;
    });
    ok("notification stored", n?.notifications[0].title === "Quán có đơn mới", n);
    await call("PATCH", "/notifications/read-all", seller1.t);
    ok("mark all read", (await call("GET", "/notifications", seller1.t)).d.unread === 0);
    ok("events need login", (await call("GET", "/events")).s === 401);
    controller.abort();
    await pump;

    await call("GET", `/messages?target_role=buyer&order_id=${o.d.shopOrders[0]._id}`, seller1.t);
    const base = (await call("GET", "/messages/unread", seller1.t)).d.total;
    await call("POST", "/messages", buyer.t, { target_role: "seller", order_id: o.d.order._id, text: "còn đó không" });
    const unread = (await call("GET", "/messages/unread", seller1.t)).d;
    ok("seller has unread message", unread.total === base + 1 && unread.orders.some((x) => x.parent_order_id === o.d.order._id), unread);
    ok("sender has none from it", !(await call("GET", "/messages/unread", buyer.t)).d.orders.some((x) => x.parent_order_id === o.d.order._id));
    await call("GET", `/messages?target_role=buyer&order_id=${o.d.shopOrders[0]._id}`, seller1.t);
    ok("reading clears unread", (await call("GET", "/messages/unread", seller1.t)).d.total === base);
    await call("POST", "/messages", buyer.t, { target_role: "admin", text: "hỏi admin" });
    ok("admin unread counted", (await call("GET", "/messages/unread", admin.t)).d.by_user[buyer.id] >= 1);
  });

  await group("thông báo đẩy", async () => {
    const keys = { p256dh: "k", auth: "a" };
    const bad = await call("POST", "/push/subscribe", buyer.t, { subscription: { endpoint: "https://evil.example.com/x", keys } });
    ok("arbitrary endpoint rejected", bad.s === 400, bad.d);
    const good = await call("POST", "/push/subscribe", buyer.t, { subscription: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys } });
    ok("browser endpoint accepted", good.s === 201, good.d);
    const key = await call("GET", "/push/public-key", buyer.t);
    ok("public key served", key.s === 200 && key.d.publicKey.length > 60, key.d);
    ok("unsubscribe", (await call("POST", "/push/unsubscribe", buyer.t, { endpoint: "https://fcm.googleapis.com/fcm/send/abc" })).s === 200);
  });

  await group("hoàn tiền qua VNPay", async () => {
    const secret = process.env.VNPAY_HASH_SECRET;
    const sign = (data) => crypto.createHmac("sha512", secret).update(data).digest("hex");
    let reply = "00";
    let seen = null;
    const mock = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        seen = JSON.parse(body);
        const expected = sign(["vnp_RequestId", "vnp_Version", "vnp_Command", "vnp_TmnCode", "vnp_TransactionType", "vnp_TxnRef", "vnp_Amount", "vnp_TransactionNo", "vnp_TransactionDate", "vnp_CreateBy", "vnp_CreateDate", "vnp_IpAddr", "vnp_OrderInfo"].map((k) => seen[k]).join("|"));
        const out = { vnp_ResponseId: "r1", vnp_Command: "refund", vnp_ResponseCode: seen.vnp_SecureHash === expected ? reply : "97", vnp_Message: "ok", vnp_TmnCode: seen.vnp_TmnCode, vnp_TxnRef: seen.vnp_TxnRef, vnp_Amount: seen.vnp_Amount, vnp_BankCode: "NCB", vnp_PayDate: "", vnp_TransactionNo: "9", vnp_TransactionType: "02", vnp_TransactionStatus: "05", vnp_OrderInfo: seen.vnp_OrderInfo };
        out.vnp_SecureHash = sign(["vnp_ResponseId", "vnp_Command", "vnp_ResponseCode", "vnp_Message", "vnp_TmnCode", "vnp_TxnRef", "vnp_Amount", "vnp_BankCode", "vnp_PayDate", "vnp_TransactionNo", "vnp_TransactionType", "vnp_TransactionStatus", "vnp_OrderInfo"].map((k) => out[k]).join("|"));
        res.end(JSON.stringify(out));
      });
    });
    await new Promise((resolve) => mock.listen(0, "127.0.0.1", resolve));
    process.env.VNPAY_API_URL = `http://127.0.0.1:${mock.address().port}`;
    t.after(() => mock.close());

    const o = await vnpOrder();
    await call("GET", "/payments/vnpay/return?" + signReturn(o.ref, o.order.total_amount));
    const url = `/admin/shop-orders/${o.shopOrder._id}/refund-vnpay`;
    ok("not refundable before cancel", (await call("POST", url, admin.t)).s === 400);
    await call("PATCH", `/orders/${o.order._id}/cancel`, buyer.t);
    ok("buyer cannot refund", (await call("POST", url, buyer.t)).s === 403);
    reply = "95";
    const rejected = await call("POST", url, admin.t);
    ok("gateway rejection reported", rejected.s === 502 && rejected.d.message.includes("95"), rejected.d);
    ok("stays pending refund", (await ShopOrder.findById(o.shopOrder._id)).status === "REFUNDING");
    reply = "00";
    const both = await Promise.all([call("POST", url, admin.t), call("POST", url, admin.t)]);
    ok("only one refund goes through", both.filter((x) => x.s === 200).length === 1, both.map((x) => [x.s, x.d?.message]));
    ok("order refunded", (await ShopOrder.findById(o.shopOrder._id)).status === "REFUNDED");
    ok("request used original date", /^\d{14}$/.test(seen.vnp_TransactionDate) && seen.vnp_Amount === o.order.total_amount * 100, seen);

    const saved = process.env.VNPAY_TMN_CODE;
    delete process.env.VNPAY_TMN_CODE;
    const o2 = await place(shopA._id, A.vs[5]._id, "VNPAY");
    const pay = await call("POST", "/payments/create", buyer.t, { order_id: o2.d.order._id });
    ok("missing gateway keys -> 503", pay.s === 503, pay.d);
    process.env.VNPAY_TMN_CODE = saved;
    const health = (await call("GET", "/health")).d.config;
    ok("health shows config without secrets", health.vnpay_configured === true && !JSON.stringify(health).includes(secret), health);
  });

  await group("admin", async () => {
    ok("suspend shop", (await call("PATCH", `/admin/shops/${shopB._id}/approve`, admin.t, { status: "suspended" })).s === 200);
    ok("hide shop", (await call("PATCH", `/admin/shops/${shopB._id}/approve`, admin.t, { status: "hidden" })).s === 200);
    await call("PATCH", `/admin/shops/${shopB._id}/approve`, admin.t, { status: "approved" });
    ok("stats", (await call("GET", "/admin/stats", admin.t)).s === 200);
    const o = await call("GET", "/admin/orders", admin.t);
    ok("orders include shop + status", o.d.orders.some((x) => x.shop_order?.status && x.shop_name), o.d.orders[0]);
    ok("category without name -> 400", (await call("POST", "/categories", admin.t, {})).s === 400);
  });

  await group("chat", async () => {
    const so = (await ShopOrder.find({ shop_id: shopA._id, status: "CONFIRMED" }))[0] || null;
    await clearCart(buyer.id);
    await add(buyer, A.vs[12]);
    const o = await call("POST", "/orders/checkout", buyer.t, { ...addr, payment_method: "COD", shop_id: String(shopA._id) });
    const sid = o.d.shopOrders[0]._id;
    ok("buyer -> seller", (await call("POST", "/messages", buyer.t, { target_role: "seller", order_id: o.d.order._id, text: "bí mật A" })).s === 201);
    const sl = await call("GET", `/messages?target_role=buyer&order_id=${sid}`, seller1.t);
    ok("seller receives", sl.d.messages.some((m) => m.text === "bí mật A"));
    const leak = await call("GET", "/messages?target_role=seller", buyer2.t);
    ok("no leak without order id", leak.s !== 200 || !leak.d.messages.some((m) => m.text === "bí mật A"), leak.d);
    const leak2 = await call("GET", "/messages", shipper2.t);
    ok("no leak of everything", leak2.s !== 200 || !leak2.d.messages.some((m) => m.text === "bí mật A"));
    ok("outsider cannot read order chat", (await call("GET", `/messages?order_id=${sid}`, buyer2.t)).s === 403);
    const sh = await Shipment.findOne({ shop_order_id: sid });
    await call("PATCH", `/shipments/${sh._id}/claim`, shipper.t);
    ok("shipper -> buyer", (await call("POST", "/messages", shipper.t, { target_role: "buyer", order_id: sid, text: "đang tới" })).s === 201);
    ok("buyer -> admin", (await call("POST", "/messages", buyer.t, { target_role: "admin", text: "cần hỗ trợ" })).s === 201);
    const th = await call("GET", "/messages/threads", admin.t);
    ok("admin sees support threads", th.s === 200 && th.d.threads.some((t) => t.user_id === buyer.id), th.d);
    ok("admin replies", (await call("POST", "/messages", admin.t, { target_role: "buyer", recipient_id: buyer.id, text: "admin đây" })).s === 201);
    const mine = await call("GET", "/messages?target_role=admin", buyer.t);
    ok("buyer sees reply", mine.d.messages.some((m) => m.text === "admin đây") && mine.d.messages.some((m) => m.text === "cần hỗ trợ"), mine.d);
    const other = await call("GET", "/messages?target_role=admin", buyer2.t);
    ok("other buyer sees none of it", other.d.messages.length === 0, other.d.messages?.length);
    const av = await call("GET", `/messages?target_role=seller&order_id=${sid}`, seller1.t);
    ok("support chat not mixed into order chat", !av.d.messages.some((m) => m.text === "cần hỗ trợ" || m.text === "admin đây"));
    ok("threads admin only", (await call("GET", "/messages/threads", buyer.t)).s === 403);
  });

});
