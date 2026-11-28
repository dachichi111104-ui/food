const { Cart, CartItem, ProductVariant, Product, Shop } = require("../models");
const ApiError = require("../utils/ApiError");
const { parseLocation, quoteShipping, MAX_DELIVERY_KM } = require("../utils/geo");
const { isShopOpen, closedReason } = require("../utils/shopHours");

const SINGLE_SHOP_MESSAGE =
  "Mỗi đơn hàng chỉ đặt được món của 1 quán. Vui lòng chọn món của một quán để thanh toán.";

const getOrCreateCart = async (userId) => {
  let cart = await Cart.findOne({ user_id: userId });
  if (!cart) {
    cart = await Cart.create({ user_id: userId });
  }
  return cart;
};

/** Lấy variant còn bán được (món đang hiển thị, quán đã duyệt), nếu không thì báo lỗi. */
const getSellableVariant = async (variantId) => {
  const variant = await ProductVariant.findOne({ _id: variantId, is_active: true });
  const product = variant && (await Product.findOne({ _id: variant.product_id, is_active: true }));
  const shop = product && (await Shop.findOne({ _id: product.shop_id, status: "approved" }));
  if (!shop) {
    throw new ApiError(404, "Món ăn này hiện không còn bán");
  }
  return { variant, product, shop };
};

const assertEnoughStock = (variant, product, quantity) => {
  const available = Math.max(0, variant.stock - variant.reserved_quantity);
  if (quantity > available) {
    throw new ApiError(
      409,
      available > 0
        ? `"${product.name}" (${variant.name}) chỉ còn ${available} phần`
        : `"${product.name}" (${variant.name}) đã hết hàng`
    );
  }
};

const addItem = async (userId, { variant_id, quantity, note }) => {
  const qty = Number(quantity);
  const { variant, product } = await getSellableVariant(variant_id);
  const cart = await getOrCreateCart(userId);

  const existing = await CartItem.findOne({ cart_id: cart._id, variant_id });
  const nextQuantity = (existing?.quantity || 0) + qty;
  assertEnoughStock(variant, product, nextQuantity);

  const cleanNote = typeof note === "string" ? note.trim().slice(0, 200) : "";

  if (existing) {
    existing.quantity = nextQuantity;
    if (cleanNote) existing.note = cleanNote;
    await existing.save();
    return existing;
  }

  return CartItem.create({ cart_id: cart._id, variant_id, quantity: qty, note: cleanNote });
};

const updateItem = async (userId, itemId, quantity, note) => {
  const cart = await getOrCreateCart(userId);
  const item = await CartItem.findOne({ _id: itemId, cart_id: cart._id });
  if (!item) {
    throw new ApiError(404, "Không tìm thấy món trong giỏ hàng");
  }
  const qty = Number(quantity);
  // Chỉ kiểm tra tồn kho khi tăng số lượng, giảm thì luôn cho phép
  if (qty > item.quantity) {
    const { variant, product } = await getSellableVariant(item.variant_id);
    assertEnoughStock(variant, product, qty);
  }
  item.quantity = qty;
  if (typeof note === "string") item.note = note.trim().slice(0, 200);
  await item.save();
  return item;
};

const removeItem = async (userId, itemId) => {
  const cart = await getOrCreateCart(userId);
  const item = await CartItem.findOneAndDelete({ _id: itemId, cart_id: cart._id });
  if (!item) {
    throw new ApiError(404, "Không tìm thấy món trong giỏ hàng");
  }
  return item;
};

/**
 * Trả về giỏ hàng đầy đủ, kèm thông tin sản phẩm/shop, đã tính subtotal.
 * Không nhóm theo shop - dùng cho trang giỏ hàng.
 */
const getCartDetail = async (userId) => {
  const cart = await getOrCreateCart(userId);
  const items = await CartItem.find({ cart_id: cart._id }).sort({ createdAt: 1 });

  const variantIds = items.map((i) => i.variant_id);
  const variants = await ProductVariant.find({ _id: { $in: variantIds } });

  const productIds = variants.map((v) => v.product_id);
  const products = await Product.find({ _id: { $in: productIds } });

  const shopIds = products.map((p) => p.shop_id);
  const shops = await Shop.find({ _id: { $in: shopIds } });

  const enrichedItems = items.map((item) => {
    const variant = variants.find((v) => v._id.toString() === item.variant_id.toString());
    const product = variant
      ? products.find((p) => p._id.toString() === variant.product_id.toString())
      : null;
    const shop = product
      ? shops.find((s) => s._id.toString() === product.shop_id.toString())
      : null;

    const available = variant ? Math.max(0, variant.stock - variant.reserved_quantity) : 0;
    let unavailableReason = null;
    if (!variant?.is_active || !product?.is_active) unavailableReason = "Món đã ngừng bán";
    else if (shop?.status !== "approved") unavailableReason = "Quán tạm ngừng hoạt động";
    else if (available <= 0) unavailableReason = "Hết hàng";
    else if (item.quantity > available) unavailableReason = `Chỉ còn ${available} phần`;

    return {
      item_id: item._id,
      quantity: item.quantity,
      note: item.note || "",
      variant: variant ? { id: variant._id, name: variant.name, price: variant.price, available } : null,
      product: product ? { id: product._id, name: product.name, image_url: product.image_url } : null,
      shop: shop
        ? {
            id: shop._id,
            _id: shop._id,
            name: shop.name,
            address: shop.address,
            location: parseLocation(shop),
            is_open: isShopOpen(shop),
            closed_reason: isShopOpen(shop) ? null : closedReason(shop),
          }
        : null,
      is_available: !unavailableReason,
      unavailable_reason: unavailableReason,
      line_total: variant ? variant.price * item.quantity : 0,
    };
  });

  return {
    cart_id: cart._id,
    items: enrichedItems,
    total_items: enrichedItems.length,
    total_amount: enrichedItems.reduce((sum, i) => sum + i.line_total, 0),
  };
};

const toIdList = (value) => {
  if (!value) return [];
  const list = Array.isArray(value) ? value : String(value).split(",");
  return [...new Set(list.map((id) => String(id).trim()).filter(Boolean))];
};

/**
 * Gom các món được chọn thành ĐÚNG MỘT nhóm quán (1 đơn hàng = 1 quán).
 * Dùng chung cho "xem trước thanh toán" và "đặt hàng thật".
 * Vẫn trả về mảng shopOrders (luôn 1 phần tử) để giữ nguyên định dạng API.
 */
const getCheckoutGroup = async (userId, { shopId = null, itemIds = null, location = null } = {}) => {
  const cartDetail = await getCartDetail(userId);

  if (cartDetail.items.length === 0) {
    throw new ApiError(400, "Giỏ hàng của bạn đang trống.");
  }

  let selected = cartDetail.items;
  const wanted = toIdList(itemIds);
  if (wanted.length) {
    selected = selected.filter((i) => wanted.includes(String(i.item_id)));
    if (selected.length !== wanted.length) {
      throw new ApiError(409, "Giỏ hàng đã thay đổi, vui lòng kiểm tra lại giỏ hàng.");
    }
  }

  if (shopId) {
    const ofShop = selected.filter((i) => i.shop && String(i.shop.id) === String(shopId));
    if (wanted.length && ofShop.length !== selected.length) {
      throw new ApiError(400, SINGLE_SHOP_MESSAGE);
    }
    selected = ofShop;
  }

  if (selected.length === 0) {
    throw new ApiError(404, "Không tìm thấy món ăn cần thanh toán trong giỏ hàng.");
  }

  const shopIds = new Set(selected.filter((i) => i.shop).map((i) => String(i.shop.id)));
  if (shopIds.size > 1) {
    throw new ApiError(400, SINGLE_SHOP_MESSAGE);
  }

  const invalid = selected.find((i) => !i.is_available);
  if (invalid) {
    const name = invalid.product?.name || "Một món trong giỏ";
    throw new ApiError(409, `${name}: ${invalid.unavailable_reason}. Vui lòng cập nhật giỏ hàng.`);
  }

  const group = buildGroup(selected, location);
  return { shopOrders: [group], order_total: group.subtotal_amount + group.shipping_fee };
};

const buildGroup = (items, location) => {
  const shop = items[0].shop;
  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const quote = quoteShipping(shop.location, location);

  return {
    shop_id: shop.id,
    shop_name: shop.name,
    shop_address: shop.address,
    shop_location: shop.location,
    items,
    subtotal_amount: subtotal,
    shipping_fee: quote.shipping_fee,
    distance_km: quote.distance_km,
    out_of_range: quote.out_of_range,
    max_delivery_km: MAX_DELIVERY_KM,
    shop_open: shop.is_open,
    closed_reason: shop.closed_reason,
  };
};

/**
 * Xem trước thanh toán. Chưa chỉ định quán/món mà giỏ có nhiều quán thì trả về
 * từng quán để người dùng CHỌN MỘT (việc đặt hàng luôn chỉ nhận 1 quán).
 */
const getCheckoutPreview = async (userId, options = {}) => {
  if (!options.shopId && !toIdList(options.itemIds).length) {
    const { items } = await getCartDetail(userId);
    const sellable = items.filter((i) => i.is_available);
    const shopIds = [...new Set(sellable.map((i) => String(i.shop.id)))];
    if (shopIds.length > 1) {
      const shopOrders = shopIds.map((id) =>
        buildGroup(sellable.filter((i) => String(i.shop.id) === id), options.location)
      );
      return {
        shopOrders,
        requires_shop_choice: true,
        order_total: shopOrders.reduce((sum, g) => sum + g.subtotal_amount + g.shipping_fee, 0),
      };
    }
  }
  return getCheckoutGroup(userId, options);
};

module.exports = {
  getOrCreateCart,
  addItem,
  updateItem,
  removeItem,
  getCartDetail,
  getCheckoutGroup,
  getCheckoutPreview,
  SINGLE_SHOP_MESSAGE,
};
