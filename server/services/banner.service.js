const { Banner } = require("../models");
const ApiError = require("../utils/ApiError");

const listPublicBanners = async () => {
  const now = new Date();
  return await Banner.find({
    is_active: true,
    $and: [
      { $or: [{ start_date: { $lte: now } }, { start_date: null }] },
      { $or: [{ end_date: { $gte: now } }, { end_date: null }] },
    ],
  }).sort({ priority: -1, createdAt: -1 });
};

const listAllBanners = async () => {
  return await Banner.find().sort({ priority: -1, createdAt: -1 });
};

const EDITABLE = ["title", "image_url", "description", "target_url", "priority", "is_active", "start_date", "end_date"];

/** Lọc trường được sửa; ngày để trống = không giới hạn */
const parseBanner = (data) => {
  const fields = {};
  for (const key of EDITABLE) {
    if (data[key] !== undefined) fields[key] = data[key];
  }
  for (const key of ["start_date", "end_date"]) {
    if (fields[key] === "" || fields[key] === "null") fields[key] = null;
    else if (fields[key] !== undefined && Number.isNaN(new Date(fields[key]).getTime())) {
      throw new ApiError(400, "Ngày hiển thị banner không hợp lệ");
    }
  }
  return fields;
};

const assertDateOrder = (banner) => {
  if (banner.start_date && banner.end_date && banner.end_date <= banner.start_date) {
    throw new ApiError(400, "Ngày kết thúc phải sau ngày bắt đầu");
  }
};

const createBanner = async (data) => {
  const banner = new Banner(parseBanner(data));
  assertDateOrder(banner);
  return await banner.save();
};

const updateBanner = async (id, data) => {
  const banner = await Banner.findById(id);
  if (!banner) throw new ApiError(404, "Banner không tồn tại");
  banner.set(parseBanner(data));
  assertDateOrder(banner);
  return await banner.save();
};

const deleteBanner = async (id) => {
  const banner = await Banner.findByIdAndDelete(id);
  if (!banner) throw new ApiError(404, "Banner không tồn tại");
  return { message: "Xoá banner thành công" };
};

module.exports = {
  listPublicBanners,
  listAllBanners,
  createBanner,
  updateBanner,
  deleteBanner,
};
