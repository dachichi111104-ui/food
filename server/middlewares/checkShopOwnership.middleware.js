const { Shop } = require("../models");
const ApiError = require("../utils/ApiError");

// Gắn req.shop nếu Seller đang thao tác đúng shop của mình
const checkShopOwnership = async (req, res, next) => {
  try {
    const shopId = req.query.shop_id || req.headers["x-shop-id"] || req.body?.shop_id;
    let shop;
    if (shopId) {
      shop = await Shop.findOne({ _id: shopId, user_id: req.user.id });
    } else {
      // Không chỉ định quán: ưu tiên quán đã duyệt nếu chủ quán có nhiều quán
      shop =
        (await Shop.findOne({ user_id: req.user.id, status: "approved" }).sort({ createdAt: 1 })) ||
        (await Shop.findOne({ user_id: req.user.id }).sort({ createdAt: 1 }));
    }
    if (!shop) {
      return next(new ApiError(404, "You don't have a shop yet"));
    }
    req.shop = shop;
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = checkShopOwnership;