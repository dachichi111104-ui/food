/** Giờ mở/đóng cửa quán, tính theo giờ Việt Nam (GMT+7) */
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const vietnamTime = (date = new Date()) =>
  new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(11, 16);

const isShopOpen = (shop, date = new Date()) => {
  if (shop?.is_paused) return false;
  const { open_time: open, close_time: close } = shop || {};
  if (!TIME_PATTERN.test(open || "") || !TIME_PATTERN.test(close || "") || open === close) return true;
  const now = vietnamTime(date);
  // Quán bán qua đêm (vd. 18:00 - 02:00)
  return open < close ? now >= open && now < close : now >= open || now < close;
};

const closedReason = (shop) => {
  if (shop?.is_paused) return "Quán đang tạm nghỉ";
  return shop?.open_time ? `Quán đã đóng cửa, mở lại lúc ${shop.open_time}` : "Quán đang đóng cửa";
};

const withOpenState = (shop) => ({
  ...(shop?.toObject ? shop.toObject() : shop),
  is_open: isShopOpen(shop),
});

module.exports = { TIME_PATTERN, isShopOpen, closedReason, withOpenState, vietnamTime };
