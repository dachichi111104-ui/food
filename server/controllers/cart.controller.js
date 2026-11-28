const cartService = require("../services/cart.service");
const { parseLocation } = require("../utils/geo");

const getCart = async (req, res, next) => {
  try {
    const result = await cartService.getCartDetail(req.user.id);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

const addItem = async (req, res, next) => {
  try {
    const item = await cartService.addItem(req.user.id, req.body);
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
};

const updateItem = async (req, res, next) => {
  try {
    const item = await cartService.updateItem(req.user.id, req.params.id, req.body.quantity, req.body.note);
    res.status(200).json({ item });
  } catch (err) {
    next(err);
  }
};

const removeItem = async (req, res, next) => {
  try {
    await cartService.removeItem(req.user.id, req.params.id);
    res.status(200).json({ message: "Item removed" });
  } catch (err) {
    next(err);
  }
};

// Preview: xem trước thông tin đơn hàng theo quán ăn
const previewCheckout = async (req, res, next) => {
  try {
    const { shop_id, item_ids, lat, lng } = req.query;
    const result = await cartService.getCheckoutPreview(req.user.id, {
      shopId: shop_id,
      itemIds: item_ids,
      location: parseLocation({ lat, lng }),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

module.exports = { getCart, addItem, updateItem, removeItem, previewCheckout };