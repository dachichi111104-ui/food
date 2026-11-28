const crypto = require("crypto");
const moment = require("moment");
const qs = require("qs");

const {
  sortObject,
  createSecureHash,
} = require("../utils/vnpayHelpers");
const ApiError = require("../utils/ApiError");

/** Khoá VNPay chỉ lấy từ biến môi trường, không ghi sẵn trong mã nguồn */
const getCredentials = () => {
  const tmnCode = process.env.VNPAY_TMN_CODE;
  const secretKey = process.env.VNPAY_HASH_SECRET;
  if (!tmnCode || !secretKey) {
    throw new ApiError(503, "Cổng thanh toán VNPay chưa được cấu hình trên máy chủ");
  }
  return { tmnCode, secretKey };
};

const isConfigured = () => Boolean(process.env.VNPAY_TMN_CODE && process.env.VNPAY_HASH_SECRET);

const getReturnUrl = () => {
  let returnUrl = process.env.VNPAY_RETURN_URL || "http://localhost:5000/api/payments/vnpay/return";

  // Tự động làm sạch returnUrl nếu chứa placeholder dạng <backend-domain> hoặc ký tự nguy hiểm <>
  if (returnUrl.includes("<") || returnUrl.includes(">")) {
    returnUrl = returnUrl
      .replace(/<backend-domain>/gi, "food-f18t")
      .replace(/<.*?>/g, "food-f18t")
      .replace(/[<>]/g, "");
  }

  // Nếu deploy trên Render mà returnUrl vẫn là localhost hoặc chưa đủ chuẩn, tự động gán domain thật của Render
  if (process.env.RENDER && (returnUrl.includes("localhost") || returnUrl.includes("127.0.0.1") || !returnUrl.startsWith("http"))) {
    returnUrl = "https://food-f18t.onrender.com/api/payments/vnpay/return";
  }
  return returnUrl;
};

// VNPay yêu cầu giờ Việt Nam (GMT+7), không phụ thuộc múi giờ máy chủ
const vnpayDate = (date = new Date()) => moment(date).utcOffset(7).format("YYYYMMDDHHmmss");

const normalizeIp = (ip) => {
  const value = ip || "127.0.0.1";
  if (value === "::1") return "127.0.0.1";
  return value.startsWith("::ffff:") ? value.slice(7) : value;
};

const buildPaymentUrl = ({
  orderId,
  amount,
  txnRef,
  ipAddr,
  bankCode,
  createDate = vnpayDate(),
}) => {
  const { tmnCode, secretKey } = getCredentials();
  const vnpUrl = process.env.VNPAY_URL || "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";

  let vnp_Params = {
    vnp_Version: "2.1.0",
    vnp_Command: "pay",
    vnp_TmnCode: tmnCode,
    vnp_Locale: "vn",
    vnp_CurrCode: "VND",
    vnp_TxnRef: txnRef,
    vnp_OrderInfo: `Thanh toan don hang ${orderId}`,
    vnp_OrderType: "other",
    vnp_Amount: Math.round(Number(amount) * 100),
    vnp_ReturnUrl: getReturnUrl(),
    vnp_IpAddr: normalizeIp(ipAddr),
    vnp_CreateDate: createDate,
  };

  if (bankCode) {
    vnp_Params.vnp_BankCode = bankCode;
  }

  // Sort + encode theo format VNPay
  vnp_Params = sortObject(vnp_Params);

  // Tạo chữ ký từ dữ liệu đã encode
  const secureHash = createSecureHash(
    vnp_Params,
    secretKey
  );

  // Thêm chữ ký
  vnp_Params.vnp_SecureHash = secureHash;

  // Quan trọng:
  // Các value đã được encode ở sortObject()
  // nên KHÔNG encode thêm lần nữa.
  const paymentUrl =
    `${vnpUrl}?${qs.stringify(vnp_Params, { encode: false })}`;

  return paymentUrl;
};


// Verify chữ ký khi VNPay redirect về
const verifyReturnUrl = (query) => {
  const { secretKey } = getCredentials();

  const receivedHash = query.vnp_SecureHash;

  if (!receivedHash) {
    return false;
  }

  const params = { ...query };

  delete params.vnp_SecureHash;
  delete params.vnp_SecureHashType;

  const sorted = sortObject(params);

  const computedHash = createSecureHash(
    sorted,
    secretKey
  );

  return computedHash.toLowerCase() === receivedHash.toLowerCase();
};

/* ── API hoàn tiền (merchant_webapi) ── */
const hmac = (secret, data) => crypto.createHmac("sha512", secret).update(Buffer.from(data, "utf-8")).digest("hex");
const joinFields = (source, fields) => fields.map((f) => source[f] ?? "").join("|");

const REFUND_REQUEST_FIELDS = [
  "vnp_RequestId", "vnp_Version", "vnp_Command", "vnp_TmnCode", "vnp_TransactionType", "vnp_TxnRef",
  "vnp_Amount", "vnp_TransactionNo", "vnp_TransactionDate", "vnp_CreateBy", "vnp_CreateDate",
  "vnp_IpAddr", "vnp_OrderInfo",
];
const REFUND_RESPONSE_FIELDS = [
  "vnp_ResponseId", "vnp_Command", "vnp_ResponseCode", "vnp_Message", "vnp_TmnCode", "vnp_TxnRef",
  "vnp_Amount", "vnp_BankCode", "vnp_PayDate", "vnp_TransactionNo", "vnp_TransactionType",
  "vnp_TransactionStatus", "vnp_OrderInfo",
];

const REFUND_MESSAGES = {
  "02": "Mã kết nối (TmnCode) không hợp lệ",
  "03": "Dữ liệu gửi sang VNPay không đúng định dạng",
  "91": "VNPay không tìm thấy giao dịch cần hoàn",
  "94": "Giao dịch đã được gửi yêu cầu hoàn trước đó, VNPay đang xử lý",
  "95": "Giao dịch này không thành công bên VNPay nên không thể hoàn",
  "97": "Chữ ký không hợp lệ",
  "99": "VNPay trả về lỗi khác (môi trường sandbox có thể chưa bật quyền hoàn tiền)",
};

/** Hoàn toàn bộ một giao dịch. Trả về { ok, code, message, requestId }. */
const refundTransaction = async ({ txnRef, amount, transactionNo, transactionDate, createBy, ipAddr }) => {
  const { tmnCode, secretKey } = getCredentials();
  const apiUrl = process.env.VNPAY_API_URL || "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction";

  const body = {
    vnp_RequestId: crypto.randomBytes(16).toString("hex"),
    vnp_Version: "2.1.0",
    vnp_Command: "refund",
    vnp_TmnCode: tmnCode,
    vnp_TransactionType: "02",
    vnp_TxnRef: txnRef,
    vnp_Amount: Math.round(Number(amount) * 100),
    vnp_TransactionNo: transactionNo || "",
    vnp_TransactionDate: transactionDate,
    vnp_CreateBy: createBy,
    vnp_CreateDate: vnpayDate(),
    vnp_IpAddr: normalizeIp(ipAddr),
    vnp_OrderInfo: `Hoan tien giao dich ${txnRef}`,
  };
  body.vnp_SecureHash = hmac(secretKey, joinFields(body, REFUND_REQUEST_FIELDS));

  let res;
  let data;
  try {
    res = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    data = await res.json();
  } catch (err) {
    console.error("[VNPay] Refund request failed:", res ? `HTTP ${res.status}` : "", err.message);
    throw new ApiError(
      502,
      res
        ? `VNPay trả về trang lỗi (HTTP ${res.status}), chưa hoàn được tiền. Hãy thử lại sau, hoặc chuyển khoản rồi bấm "Đã hoàn thủ công".`
        : "Không kết nối được tới VNPay, vui lòng thử lại sau"
    );
  }

  const code = String(data.vnp_ResponseCode || "");
  if (code === "00") {
    const expected = hmac(secretKey, joinFields(data, REFUND_RESPONSE_FIELDS));
    if (String(data.vnp_SecureHash || "").toLowerCase() !== expected) {
      return { ok: false, code: "97", message: "Chữ ký phản hồi của VNPay không khớp", requestId: body.vnp_RequestId };
    }
  }
  return {
    ok: code === "00",
    code,
    message: code === "00" ? "VNPay đã nhận yêu cầu hoàn tiền" : REFUND_MESSAGES[code] || data.vnp_Message || "VNPay từ chối yêu cầu",
    requestId: body.vnp_RequestId,
  };
};

module.exports = {
  isConfigured,
  getReturnUrl,
  vnpayDate,
  buildPaymentUrl,
  verifyReturnUrl,
  refundTransaction,
};
