const { Voucher } = require("../models");
const ApiError = require("../utils/ApiError");

const listPublicVouchers = async (shopId) => {
  const now = new Date();
  const filter = {
    is_active: true,
    valid_from: { $lte: now },
    valid_to: { $gte: now },
  };

  if (shopId) {
    filter.$or = [{ shop_id: null }, { shop_id: shopId }];
  } else {
    filter.shop_id = null;
  }

  const vouchers = await Voucher.find(filter).sort({ discount_value: -1 });
  return vouchers.filter((v) => v.usage_limit == null || v.used_count < v.usage_limit);
};

const applyVoucher = async ({ code, order_subtotal, shop_id }) => {
  if (!code) throw new ApiError(400, "Vui lòng nhập mã ưu đãi");
  const voucher = await Voucher.findOne({ code: code.trim().toUpperCase(), is_active: true });
  if (!voucher) throw new ApiError(404, "Mã ưu đãi không tồn tại hoặc đã hết hạn");

  const now = new Date();
  if (voucher.valid_from && now < voucher.valid_from) {
    throw new ApiError(400, "Mã ưu đãi chưa đến thời gian sử dụng");
  }
  if (voucher.valid_to && now > voucher.valid_to) {
    throw new ApiError(400, "Mã ưu đãi đã hết hạn sử dụng");
  }
  if (voucher.usage_limit != null && voucher.used_count >= voucher.usage_limit) {
    throw new ApiError(400, "Mã ưu đãi đã hết lượt sử dụng");
  }
  if (voucher.shop_id && String(voucher.shop_id) !== String(shop_id || "")) {
    throw new ApiError(400, "Mã ưu đãi không áp dụng cho quán ăn này");
  }
  if (voucher.min_order_amount && order_subtotal < voucher.min_order_amount) {
    throw new ApiError(
      400,
      `Đơn hàng tối thiểu ${voucher.min_order_amount.toLocaleString()}đ để dùng mã này`
    );
  }

  let discountAmount = 0;
  if (voucher.discount_type === "PERCENT") {
    discountAmount = Math.round((order_subtotal * voucher.discount_value) / 100);
    if (voucher.max_discount_amount && discountAmount > voucher.max_discount_amount) {
      discountAmount = voucher.max_discount_amount;
    }
  } else {
    discountAmount = voucher.discount_value;
  }

  // Chặn discount lớn hơn subtotal
  if (discountAmount > order_subtotal) {
    discountAmount = order_subtotal;
  }

  return {
    voucher_id: voucher._id,
    code: voucher.code,
    discount_amount: discountAmount,
    discount_type: voucher.discount_type,
    discount_value: voucher.discount_value,
  };
};

/** Kiểm tra và chuẩn hoá dữ liệu voucher (dùng chung cho tạo và sửa) */
const parseVoucher = (data) => {
  const code = String(data.code || "").trim().toUpperCase();
  const discount_value = Number(data.discount_value);
  const min_order_amount = Number(data.min_order_amount || 0);
  const max_discount_amount = data.max_discount_amount ? Number(data.max_discount_amount) : null;
  const usage_limit = data.usage_limit ? Number(data.usage_limit) : null;
  const valid_from = new Date(data.valid_from);
  const valid_to = new Date(data.valid_to);

  if (!/^[A-Z0-9_-]{3,20}$/.test(code)) {
    throw new ApiError(400, "Mã voucher gồm 3-20 ký tự chữ không dấu hoặc số");
  }
  if (!["PERCENT", "FIXED"].includes(data.discount_type)) {
    throw new ApiError(400, "Loại giảm giá không hợp lệ");
  }
  if (!(discount_value > 0) || (data.discount_type === "PERCENT" && discount_value > 100)) {
    throw new ApiError(400, "Giá trị giảm không hợp lệ (phần trăm tối đa 100)");
  }
  if (!(min_order_amount >= 0) || (max_discount_amount !== null && !(max_discount_amount > 0))) {
    throw new ApiError(400, "Số tiền tối thiểu / giảm tối đa không hợp lệ");
  }
  if (usage_limit !== null && !(Number.isInteger(usage_limit) && usage_limit > 0)) {
    throw new ApiError(400, "Giới hạn lượt dùng phải là số nguyên dương");
  }
  if (Number.isNaN(valid_from.getTime()) || Number.isNaN(valid_to.getTime()) || valid_to <= valid_from) {
    throw new ApiError(400, "Thời gian kết thúc phải sau thời gian bắt đầu");
  }

  return {
    code,
    shop_id: data.shop_id || null,
    discount_type: data.discount_type,
    discount_value,
    min_order_amount,
    max_discount_amount,
    usage_limit,
    valid_from,
    valid_to,
  };
};

const createVoucher = async (data = {}) => {
  const fields = parseVoucher(data);
  const existing = await Voucher.findOne({ code: fields.code });
  if (existing) throw new ApiError(409, "Mã voucher đã tồn tại");
  return await Voucher.create(fields);
};

/** Sửa voucher; chỉ gửi { is_active } để bật/tắt nhanh */
const updateVoucher = async (id, data = {}) => {
  const voucher = await Voucher.findById(id);
  if (!voucher) throw new ApiError(404, "Voucher không tồn tại");

  const editsContent = Object.keys(data).some((key) => key !== "is_active");
  if (editsContent) {
    const fields = parseVoucher({ ...voucher.toObject(), ...data });
    if (fields.code !== voucher.code) {
      if (voucher.used_count > 0) {
        throw new ApiError(400, "Mã đã có lượt dùng nên không đổi được tên mã");
      }
      if (await Voucher.exists({ code: fields.code })) throw new ApiError(409, "Mã voucher đã tồn tại");
    }
    voucher.set(fields);
  }
  if (data.is_active !== undefined) voucher.is_active = String(data.is_active) === "true";
  await voucher.save();
  return voucher;
};

const listAllVouchers = async () => {
  return await Voucher.find().sort({ createdAt: -1 });
};

const deleteVoucher = async (id) => {
  const voucher = await Voucher.findByIdAndDelete(id);
  if (!voucher) throw new ApiError(404, "Voucher không tồn tại");
  return { message: "Xoá voucher thành công" };
};

module.exports = {
  listPublicVouchers,
  applyVoucher,
  createVoucher,
  updateVoucher,
  listAllVouchers,
  deleteVoucher,
};
