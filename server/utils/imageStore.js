/**
 * Lưu ảnh dạng data URL lên Cloudinary và trả về đường dẫn, để MongoDB không phải chứa ảnh.
 * IMAGE_STORAGE=inline (dùng khi test) giữ nguyên dữ liệu, không gọi dịch vụ ngoài.
 */
const cloudinary = require("../config/cloudinary");
const ApiError = require("./ApiError");

const storeImage = async (image, folder = "food_delivery/reports") => {
  if (!image.startsWith("data:") || process.env.IMAGE_STORAGE === "inline") return image;
  try {
    const result = await cloudinary.uploader.upload(image, {
      folder,
      resource_type: "image",
      transformation: [{ width: 1600, height: 1600, crop: "limit" }],
    });
    return result.secure_url;
  } catch (err) {
    console.error("[ImageStore] Upload failed:", err.message);
    throw new ApiError(502, "Không tải được ảnh lên, vui lòng thử lại");
  }
};

module.exports = { storeImage };
