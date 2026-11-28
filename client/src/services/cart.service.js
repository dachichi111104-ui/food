import api from "./api";

export const getCart = () => api.get("/cart").then((r) => r.data);
export const addToCart = (variant_id, quantity, note) =>
  api.post("/cart/items", { variant_id, quantity, note }).then((r) => r.data);
export const updateCartItem = (itemId, quantity) =>
  api.patch(`/cart/items/${itemId}`, { quantity }).then((r) => r.data);
export const removeCartItem = (itemId) =>
  api.delete(`/cart/items/${itemId}`).then((r) => r.data);
// params: { shop_id, item_ids: "id1,id2", lat, lng }
export const getCheckoutPreview = (params = {}) =>
  api.get("/cart/checkout-preview", { params }).then((r) => r.data);
