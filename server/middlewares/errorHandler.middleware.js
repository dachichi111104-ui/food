const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || "Lỗi hệ thống máy chủ. Vui lòng thử lại sau!";

  // Lỗi do dữ liệu đầu vào không hợp lệ -> 4xx thay vì 500
  if (err.name === "ValidationError") {
    statusCode = 400;
    message = "Dữ liệu không hợp lệ hoặc còn thiếu thông tin bắt buộc";
  } else if (err.name === "CastError") {
    statusCode = 400;
    message = "Mã định danh hoặc dữ liệu không hợp lệ";
  } else if (err.code === 11000) {
    statusCode = 409;
    message = "Dữ liệu đã tồn tại";
  } else if (err.name === "MulterError") {
    statusCode = 400;
    message = err.code === "LIMIT_FILE_SIZE" ? "Ảnh tải lên tối đa 5MB" : "Tệp tải lên không hợp lệ";
  } else if (err.type === "entity.too.large") {
    statusCode = 413;
    message = "Dữ liệu gửi lên quá lớn, vui lòng giảm số lượng hoặc kích thước ảnh";
  }

  if (statusCode === 500) {
    console.error(err.stack);
  }

  res.status(statusCode).json({ message });
};

module.exports = errorHandler;