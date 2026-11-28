/**
 * Gửi email (hiện chỉ dùng cho quên mật khẩu).
 * - Mặc định gửi qua SMTP (EMAIL_HOST, EMAIL_USER, EMAIL_PASS).
 * - Nếu có BREVO_API_KEY thì gửi qua HTTPS API của Brevo: cần thiết trên máy chủ chặn
 *   cổng SMTP (vd. gói miễn phí của Render).
 */
const nodemailer = require("nodemailer");

const TIMEOUT_MS = 15000;

const smtpTransport = () => {
  const port = Number(process.env.EMAIL_PORT || 587);
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST || "smtp.gmail.com",
    port,
    secure: port === 465, // true for 465, false for other ports (587)
    auth: { user: process.env.EMAIL_USER || "", pass: process.env.EMAIL_PASS || "" },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
};

const provider = () => (process.env.BREVO_API_KEY ? "brevo" : "smtp");

const isConfigured = () =>
  provider() === "brevo"
    ? Boolean(process.env.EMAIL_USER)
    : Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS);

const sendViaBrevo = async (to, subject, html) => {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      sender: { name: "FoodGo Platform", email: process.env.EMAIL_USER },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Brevo API responded ${res.status}`);
  return res.json();
};

/** Trả về null nếu gửi lỗi (không làm sập ứng dụng) */
const sendMail = async (to, subject, html) => {
  try {
    const info =
      provider() === "brevo"
        ? await sendViaBrevo(to, subject, html)
        : await smtpTransport().sendMail({
            from: process.env.EMAIL_FROM || `"FoodGo Platform" <${process.env.EMAIL_USER}>`,
            to,
            subject,
            html,
          });
    console.log(`[EmailService] Email sent: ${info.messageId}`);
    return info;
  } catch (err) {
    console.error("[EmailService] Failed to send email:", err.message);
    return null;
  }
};

/* Trạng thái đăng nhập máy chủ mail, hiển thị ở /api/health để kiểm tra sau khi deploy */
let mailReady = null;

const checkMail = async () => {
  if (!isConfigured()) mailReady = false;
  else if (provider() === "brevo") mailReady = true;
  else {
    try {
      await smtpTransport().verify();
      mailReady = true;
    } catch (err) {
      console.error("[EmailService] SMTP check failed:", err.message.split("\n")[0]);
      mailReady = false;
    }
  }
  return mailReady;
};

const status = () => ({ mail_provider: provider(), mail_configured: isConfigured(), mail_ready: mailReady });

module.exports = { sendMail, checkMail, status };
