const { Product, ProductVariant, Shop, OrderItem, ShopOrder, Review } = require("../models");
const ApiError = require("../utils/ApiError");

/** Chuẩn hoá & kiểm tra danh sách loại (size) của món */
const parseVariants = (input) => {
  let list = input;
  if (typeof input === "string") {
    try {
      list = JSON.parse(input);
    } catch {
      throw new ApiError(400, "Danh sách loại món không hợp lệ");
    }
  }
  if (!Array.isArray(list) || list.length === 0) {
    throw new ApiError(400, "Món ăn cần ít nhất 1 loại");
  }
  return list.map((v) => {
    const name = String(v?.name || "").trim();
    const price = Number(v?.price);
    const stock = Number(v?.stock);
    if (!name || !Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) {
      throw new ApiError(400, "Mỗi loại cần tên, giá không âm và tồn kho là số nguyên không âm");
    }
    return { _id: v._id, name, price, stock };
  });
};

const createProduct = async (shopId, data) => {
  const variants = parseVariants(data.variants);

  const product = await Product.create({
    shop_id: shopId,
    category_id: data.category_id,
    name: data.name,
    description: data.description,
    image_url: data.image_url,
  });

  const variantDocs = await ProductVariant.insertMany(
    variants.map((v) => ({
      product_id: product._id,
      name: v.name,
      price: v.price,
      stock: v.stock,
      reserved_quantity: 0,
    }))
  );

  return { product, variants: variantDocs };
};

/** Món ăn phải thuộc một trong các quán của người dùng */
const getOwnedProduct = async (userId, productId) => {
  const product = await Product.findById(productId);
  const owned = product && (await Shop.exists({ _id: product.shop_id, user_id: userId }));
  if (!owned) {
    throw new ApiError(404, "Không tìm thấy món ăn thuộc quán của bạn");
  }
  return product;
};

const getMyProductDetail = async (userId, productId) => {
  const product = await getOwnedProduct(userId, productId);
  const variants = await ProductVariant.find({ product_id: product._id, is_active: true });
  return { product, variants };
};

/** Cập nhật loại món: sửa loại cũ, thêm loại mới, ẩn loại bị xoá khỏi danh sách */
const syncVariants = async (productId, input) => {
  const incoming = parseVariants(input);
  const current = await ProductVariant.find({ product_id: productId });
  const byId = new Map(current.map((v) => [String(v._id), v]));

  for (const v of incoming) {
    if (!v._id) continue;
    const existing = byId.get(String(v._id));
    if (!existing) throw new ApiError(400, "Loại món không thuộc sản phẩm này");
    if (v.stock < existing.reserved_quantity) {
      throw new ApiError(
        400,
        `Loại "${v.name}" đang có ${existing.reserved_quantity} phần chờ thanh toán, tồn kho không thể thấp hơn`
      );
    }
  }

  const kept = new Set();
  for (const v of incoming) {
    if (v._id) {
      kept.add(String(v._id));
      await ProductVariant.updateOne(
        { _id: v._id },
        { name: v.name, price: v.price, stock: v.stock, is_active: true }
      );
    } else {
      await ProductVariant.create({ product_id: productId, name: v.name, price: v.price, stock: v.stock });
    }
  }
  await ProductVariant.updateMany(
    { product_id: productId, _id: { $in: current.filter((v) => !kept.has(String(v._id))).map((v) => v._id) } },
    { is_active: false }
  );
};

const updateProduct = async (userId, productId, data) => {
  const product = await getOwnedProduct(userId, productId);

  if (data.name) product.name = data.name;
  if (data.description !== undefined) product.description = data.description;
  if (data.category_id) product.category_id = data.category_id;
  if (data.image_url) product.image_url = data.image_url;
  if (data.is_active !== undefined) product.is_active = data.is_active;

  await product.validate();
  if (data.variants !== undefined) await syncVariants(product._id, data.variants);
  await product.save();
  return product;
};

const deleteProduct = async (userId, productId) => {
  const product = await getOwnedProduct(userId, productId);
  // Soft delete: chỉ ẩn đi, không xoá cứng để giữ toàn vẹn dữ liệu Order cũ
  product.is_active = false;
  await product.save();
  return product;
};

const getMyShopProducts = async (shopId) => {
  const products = await Product.find({ shop_id: shopId }).sort({ createdAt: -1 });
  const productIds = products.map((p) => p._id);
  const variants = await ProductVariant.find({ product_id: { $in: productIds }, is_active: true });

  const raw = products.map((p) => ({
    ...p.toObject(),
    variants: variants.filter((v) => v.product_id.toString() === p._id.toString()),
  }));

  return await enrichProducts(raw);
};

/**
 * Helper: tính order_count và average_rating cho danh sách products
 * Chỉ tính từ đơn COMPLETED (đã giao xong).
 */
const enrichProducts = async (products) => {
  if (!products.length) return products;

  const productIds = products.map((p) => p._id || p.id);

  // 1. Lấy tất cả variant thuộc các product này
  const variants = await ProductVariant.find({ product_id: { $in: productIds } })
    .select("_id product_id").lean();
  const variantIds = variants.map((v) => v._id);

  // Map: variantId (string) -> productId (string)
  const variantToProduct = {};
  variants.forEach((v) => { variantToProduct[v._id.toString()] = v.product_id.toString(); });

  // 2. ShopOrder đã COMPLETED
  const completedSoIds = (
    await ShopOrder.find({ status: "COMPLETED" }).select("_id").lean()
  ).map((so) => so._id);

  // 3. OrderItems của các variant này trong đơn COMPLETED
  const orderItems = await OrderItem.find({
    variant_id: { $in: variantIds },
    shop_order_id: { $in: completedSoIds },
  }).select("_id variant_id quantity").lean();

  // 4. order_count: tổng quantity bán được (COMPLETED) theo product
  const orderCountMap = {};
  orderItems.forEach((oi) => {
    const pId = variantToProduct[oi.variant_id.toString()];
    if (pId) orderCountMap[pId] = (orderCountMap[pId] || 0) + oi.quantity;
  });

  // 5. Rating: lấy reviews của tất cả orderItems, group theo productId
  const orderItemIds = orderItems.map((oi) => oi._id);
  const reviews = await Review.find({ order_item_id: { $in: orderItemIds } })
    .select("order_item_id rating").lean();

  // Map orderItemId -> productId
  const oiToProduct = {};
  orderItems.forEach((oi) => {
    oiToProduct[oi._id.toString()] = variantToProduct[oi.variant_id.toString()];
  });

  const ratingByProduct = {}; // productId -> { sum, count }
  reviews.forEach((r) => {
    const pId = oiToProduct[r.order_item_id.toString()];
    if (!pId) return;
    if (!ratingByProduct[pId]) ratingByProduct[pId] = { sum: 0, count: 0 };
    ratingByProduct[pId].sum += r.rating;
    ratingByProduct[pId].count += 1;
  });

  return products.map((p) => {
    const pId = (p._id || p.id).toString();
    const rEntry = ratingByProduct[pId];
    return {
      ...p,
      order_count: orderCountMap[pId] || 0,
      average_rating: rEntry ? parseFloat((rEntry.sum / rEntry.count).toFixed(1)) : null,
    };
  });
};


// Public: chỉ sản phẩm active thuộc shop đã approved
const listPublicProducts = async ({ shop_id, category_id, search, page = 1, limit = 20 }) => {
  const filter = { is_active: true };
  if (shop_id) filter.shop_id = shop_id;
  if (category_id) filter.category_id = category_id;
  if (search && search.trim()) {
    filter.name = { $regex: search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  }

  let approvedShopIds = null;
  if (!shop_id) {
    const approvedShops = await Shop.find({ status: "approved" }).select("_id");
    approvedShopIds = approvedShops.map((s) => s._id);
    filter.shop_id = { $in: approvedShopIds };
  } else {
    const shop = await Shop.findOne({ _id: shop_id, status: "approved" });
    if (!shop) throw new ApiError(404, "Shop not found");
  }

  const products = await Product.find(filter)
    .skip((page - 1) * limit)
    .limit(Number(limit))
    .sort({ createdAt: -1 });

  const productIds = products.map((p) => p._id);
  const variants = await ProductVariant.find({
    product_id: { $in: productIds },
    is_active: true,
  });

  const total = await Product.countDocuments(filter);

  const rawProducts = products.map((p) => ({
    ...p.toObject(),
    variants: variants.filter((v) => v.product_id.toString() === p._id.toString()),
  }));

  const enriched = await enrichProducts(rawProducts);

  return {
    products: enriched,
    total,
    page: Number(page),
    limit: Number(limit),
  };
};

const getPublicProductDetail = async (productId) => {
  const product = await Product.findOne({ _id: productId, is_active: true });
  if (!product) throw new ApiError(404, "Product not found");

  const shop = await Shop.findOne({ _id: product.shop_id, status: "approved" });
  if (!shop) throw new ApiError(404, "Product not found");

  const variants = await ProductVariant.find({
    product_id: product._id,
    is_active: true,
  });

  const enriched = await enrichProducts([product.toObject()]);

  return { product: enriched[0], shop, variants };
};

module.exports = {
  createProduct,
  updateProduct,
  deleteProduct,
  getMyProductDetail,
  getMyShopProducts,
  listPublicProducts,
  getPublicProductDetail,
};