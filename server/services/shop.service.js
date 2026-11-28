const { Shop, Product, ProductVariant, ShopOrder } = require("../models");
const ApiError = require("../utils/ApiError");
const { parseLocation } = require("../utils/geo");
const { TIME_PATTERN, isShopOpen, withOpenState } = require("../utils/shopHours");
const { notifySoon, adminIds } = require("./notification.service");

/** Giờ mở/đóng cửa và công tắc tạm nghỉ (giá trị có thể đến từ FormData) */
const hourFields = (data) => {
  const fields = {};
  if (data.open_time !== undefined || data.close_time !== undefined) {
    const open_time = String(data.open_time || "").trim();
    const close_time = String(data.close_time || "").trim();
    const bothEmpty = !open_time && !close_time;
    if (!bothEmpty && !(TIME_PATTERN.test(open_time) && TIME_PATTERN.test(close_time))) {
      throw new ApiError(400, "Nhập đủ giờ mở cửa và đóng cửa theo dạng HH:MM, hoặc để trống cả hai");
    }
    Object.assign(fields, { open_time, close_time });
  }
  if (data.is_paused !== undefined) fields.is_paused = String(data.is_paused) === "true";
  return fields;
};

/** Toạ độ gửi lên (nếu có) -> trường latitude/longitude của quán */
const locationFields = (data) => {
  const location = parseLocation({ lat: data.latitude, lng: data.longitude });
  return location ? { latitude: location.lat, longitude: location.lng } : {};
};

const createShop = async (userId, data) => {
  const shop = await Shop.create({
    user_id: userId,
    name: data.name,
    description: data.description,
    address: data.address,
    city: data.city || "TP. Hồ Chí Minh",
    district: data.district,
    ward: data.ward,
    street: data.street,
    house_number: data.house_number,
    ...locationFields(data),
    ...hourFields(data),
    logo_url: data.logo_url,
    cover_url: data.cover_url,
    status: "pending", // Quán mới tạo luôn ở trạng thái chờ Admin duyệt
  });

  adminIds().then((ids) =>
    notifySoon(ids, { type: "shop_pending", title: "Quán mới chờ duyệt", body: shop.name, url: "/admin/shops" })
  );

  return shop;
};

const getMyShops = async (userId, query = {}) => {
  const filter = { user_id: userId };
  if (query.status) filter.status = query.status;
  const shops = await Shop.find(filter).sort({ createdAt: -1 });
  return shops;
};

const getMyShop = async (userId, shopId = null) => {
  const filter = { user_id: userId };
  if (shopId) filter._id = shopId;
  const shop = await Shop.findOne(filter).sort({ createdAt: -1 });
  if (!shop) {
    throw new ApiError(404, "You don't have a shop yet");
  }
  return shop;
};

const updateMyShop = async (userId, data, shopId = null) => {
  const filter = { user_id: userId };
  if (shopId) filter._id = shopId;
  const shop = await Shop.findOne(filter);
  if (!shop) {
    throw new ApiError(404, "You don't have a shop yet");
  }

  if (data.name) shop.name = data.name;
  if (data.description !== undefined) shop.description = data.description;
  if (data.address !== undefined) shop.address = data.address;
  if (data.city) shop.city = data.city;
  if (data.district !== undefined) shop.district = data.district;
  if (data.ward !== undefined) shop.ward = data.ward;
  if (data.street !== undefined) shop.street = data.street;
  if (data.house_number !== undefined) shop.house_number = data.house_number;
  shop.set(locationFields(data));
  shop.set(hourFields(data));
  if (data.logo_url) shop.logo_url = data.logo_url;
  if (data.cover_url) shop.cover_url = data.cover_url;

  // Nếu quán bị từ chối trước đó, khi sửa xong tự chuyển về pending để Admin duyệt lại
  if (shop.status === "rejected") {
    shop.status = "pending";
  }

  await shop.save();
  return shop;
};

// Public: chỉ trả shop đã approved + kèm order_count thật
const getPublicShop = async (shopId) => {
  const shop = await Shop.findOne({ _id: shopId, status: "approved" });
  if (!shop) {
    throw new ApiError(404, "Shop not found");
  }

  const order_count = await ShopOrder.countDocuments({
    shop_id: shop._id,
    status: "COMPLETED",
  });

  return { ...withOpenState(shop), order_count };
};

/**
 * listPublicShops
 * Hỗ trợ filter: search, category_id
 * Trả về kèm order_count (số đơn COMPLETED) cho từng shop
 * Sắp xếp: rating cao → mới nhất
 */
const listPublicShops = async ({ search, city, category_id, page = 1, limit = 20 }) => {
  const filter = { status: "approved" };

  const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const conditions = [];
  if (city) {
    const cleanCity = city.replace("TP.", "").replace(".", "").trim();
    const cityRegex = new RegExp(escapeRegex(cleanCity), "i");
    conditions.push({ $or: [{ city: { $regex: cityRegex } }, { address: { $regex: cityRegex } }] });
  }
  if (search && search.trim()) {
    const searchRegex = new RegExp(escapeRegex(search.trim()), "i");
    // Tìm theo tên quán, địa chỉ HOẶC tên món ăn
    const dishShopIds = await Product.distinct("shop_id", { name: { $regex: searchRegex }, is_active: true });
    conditions.push({
      $or: [
        { name: { $regex: searchRegex } },
        { address: { $regex: searchRegex } },
        { city: { $regex: searchRegex } },
        { _id: { $in: dishShopIds } },
      ],
    });
  }
  if (conditions.length) filter.$and = conditions;

  if (category_id) {
    const products = await Product.find(
      { category_id, is_active: true },
      { shop_id: 1 }
    ).lean();
    const shopIds = [...new Set(products.map((p) => p.shop_id.toString()))];
    filter._id = { $in: shopIds };
  }

  const shops = await Shop.find(filter)
    .skip((page - 1) * limit)
    .limit(Number(limit))
    .sort({ rating: -1, createdAt: -1 })
    .lean();

  const total = await Shop.countDocuments(filter);

  // Aggregate order_count cho tất cả shop cùng lúc (1 query)
  const shopIds = shops.map((s) => s._id);
  const orderCounts = await ShopOrder.aggregate([
    { $match: { shop_id: { $in: shopIds }, status: "COMPLETED" } },
    { $group: { _id: "$shop_id", count: { $sum: 1 } } },
  ]);

  const orderCountMap = {};
  orderCounts.forEach((r) => { orderCountMap[r._id.toString()] = r.count; });

  // Giá món trung bình / thấp nhất của từng quán (cho bộ lọc khoảng giá)
  const products = await Product.find({ shop_id: { $in: shopIds }, is_active: true }, { shop_id: 1 }).lean();
  const shopOfProduct = new Map(products.map((p) => [String(p._id), String(p.shop_id)]));
  const variants = await ProductVariant.find(
    { product_id: { $in: products.map((p) => p._id) }, is_active: true },
    { product_id: 1, price: 1 }
  ).lean();
  const prices = {};
  variants.forEach((v) => {
    const key = shopOfProduct.get(String(v.product_id));
    (prices[key] ||= []).push(v.price);
  });

  const shopsWithCount = shops.map((s) => {
    const list = prices[String(s._id)] || [];
    return {
      ...s,
      is_open: isShopOpen(s),
      order_count: orderCountMap[s._id.toString()] || 0,
      min_price: list.length ? Math.min(...list) : 0,
      avg_price: list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : 0,
    };
  });

  return { shops: shopsWithCount, total, page: Number(page), limit: Number(limit) };
};

module.exports = { createShop, getMyShop, getMyShops, updateMyShop, getPublicShop, listPublicShops };