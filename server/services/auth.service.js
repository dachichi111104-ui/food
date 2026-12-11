const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { OAuth2Client } = require("google-auth-library");
const { User, Cart, Shop } = require("../models");
const { signToken } = require("../utils/jwt.util");
const ApiError = require("../utils/ApiError");
const emailService = require("./email.service");
const { notifySoon, adminIds } = require("./notification.service");

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const register = async ({ name, email, password, role, phone }) => {
  const existing = await User.findOne({ email });
  if (existing) {
    throw new ApiError(409, "Email này đã được sử dụng");
  }

  const password_hash = await bcrypt.hash(password, 10);

  // Không yêu cầu xác thực email: đăng ký xong dùng được ngay
  const user = await User.create({
    name,
    email,
    password_hash,
    role: role || "buyer",
    phone,
    is_verified: true,
    // Tài xế mới phải được Admin duyệt trước khi nhận đơn
    shipper_status: role === "shipper" ? "pending" : undefined,
  });

  if (user.role === "buyer") {
    await Cart.create({ user_id: user._id });
  }

  if (user.role === "shipper") {
    adminIds().then((ids) =>
      notifySoon(ids, {
        type: "shipper_pending",
        title: "Tài xế mới chờ duyệt",
        body: `${user.name} vừa đăng ký làm tài xế.`,
        url: "/admin/shippers",
      })
    );
  }

  const token = signToken({ id: user._id, role: user.role });
  return { user: sanitizeUser(user), token };
};

const login = async ({ email, password }) => {
  const user = await User.findOne({ email });
  if (!user) {
    throw new ApiError(401, "Email hoặc mật khẩu không đúng");
  }

  if (!user.is_active) {
    throw new ApiError(403, "Tài khoản của bạn đã bị khóa");
  }

  if (user.provider === "google" && !user.password_hash) {
    throw new ApiError(400, "Tài khoản này được đăng ký bằng Google. Vui lòng đăng nhập bằng nút Google.");
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    throw new ApiError(401, "Email hoặc mật khẩu không đúng");
  }

  const token = signToken({ id: user._id, role: user.role });
  return { user: sanitizeUser(user), token };
};

const verifyEmail = async (verificationToken) => {
  if (!verificationToken) {
    throw new ApiError(400, "Mã xác thực không hợp lệ");
  }

  const user = await User.findOne({ verification_token: verificationToken });
  if (!user) {
    throw new ApiError(400, "Mã xác thực không hợp lệ hoặc đã được xác thực trước đó.");
  }

  user.is_verified = true;
  user.verification_token = null;
  await user.save();

  return { message: "Xác thực email thành công!" };
};

const forgotPassword = async (email) => {
  const user = await User.findOne({ email });
  if (!user) {
    throw new ApiError(404, "Không tìm thấy tài khoản với email này");
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  user.reset_token = resetToken;
  user.reset_token_expires = Date.now() + 15 * 60 * 1000; // 15 minutes expiration
  await user.save();

  const clientUrl = process.env.CLIENT_URL || "http://localhost:5173";
  const resetUrl = `${clientUrl}/reset-password?token=${resetToken}`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eee; borderRadius: 8px;">
      <h2 style="color: #1A365D;">Yêu cầu đặt lại mật khẩu FoodGo</h2>
      <p>Xin chào <strong>${user.name}</strong>,</p>
      <p>Bạn đã yêu cầu đặt lại mật khẩu cho tài khoản FoodGo. Vui lòng bấm vào nút bên dưới để tiến hành đặt mật khẩu mới (Liên kết có hiệu lực trong 15 phút):</p>
      <div style="margin: 24px 0;">
        <a href="${resetUrl}" style="background-color: #C53030; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; font-weight: bold; display: inline-block;">Đặt lại mật khẩu</a>
      </div>
      <p style="font-size: 12px; color: #718096;">Hoặc dán đường dẫn sau vào trình duyệt: <br><a href="${resetUrl}">${resetUrl}</a></p>
      <p style="font-size: 12px; color: #A0AEC0;">Nếu bạn không yêu cầu hành động này, vui lòng bỏ qua email này.</p>
    </div>
  `;

  const sent = await emailService.sendMail(user.email, "[FoodGo] Hướng dẫn đặt lại mật khẩu", html);
  if (!sent) {
    throw new ApiError(502, "Hiện chưa gửi được email. Vui lòng thử lại sau hoặc liên hệ hỗ trợ.");
  }

  return { message: "Đã gửi email hướng dẫn đặt lại mật khẩu. Vui lòng kiểm tra hộp thư của bạn." };
};

const resetPassword = async (token, newPassword) => {
  if (!token) {
    throw new ApiError(400, "Token đặt lại mật khẩu là bắt buộc");
  }

  const user = await User.findOne({
    reset_token: token,
    reset_token_expires: { $gt: Date.now() },
  });

  if (!user) {
    throw new ApiError(400, "Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.");
  }

  user.password_hash = await bcrypt.hash(newPassword, 10);
  user.reset_token = null;
  user.reset_token_expires = null;
  await user.save();

  return { message: "Đặt lại mật khẩu thành công. Bạn có thể đăng nhập ngay bây giờ." };
};

const changePassword = async (userId, { currentPassword, newPassword }) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, "User not found");
  }

  if (user.provider === "google" && !user.password_hash) {
    throw new ApiError(400, "Tài khoản Google không sử dụng mật khẩu hệ thống.");
  }

  const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
  if (!isMatch) {
    throw new ApiError(400, "Mật khẩu hiện tại không đúng");
  }

  if (!newPassword || newPassword.length < 6) {
    throw new ApiError(400, "Mật khẩu mới phải có ít nhất 6 ký tự");
  }

  user.password_hash = await bcrypt.hash(newPassword, 10);
  await user.save();

  return { message: "Đổi mật khẩu thành công" };
};

const loginWithGoogle = async (idToken) => {
  if (!idToken) {
    throw new ApiError(400, "id_token là bắt buộc");
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch (err) {
    // Fallback: decode token if audience is not configured or in dev testing
    throw new ApiError(401, "Google ID token không hợp lệ hoặc đã hết hạn");
  }

  const { email, name, picture, sub } = payload;
  if (!email) {
    throw new ApiError(400, "Không thể lấy email từ tài khoản Google");
  }

  let user = await User.findOne({ email });

  if (user) {
    if (!user.is_active) {
      throw new ApiError(403, "Tài khoản của bạn đã bị khóa");
    }
    user.provider = "google";
    user.provider_id = sub;
    user.is_verified = true;
    if (!user.avatar_url && picture) {
      user.avatar_url = picture;
    }
    await user.save();
  } else {
    user = await User.create({
      name: name || "Google User",
      email,
      role: "buyer",
      provider: "google",
      provider_id: sub,
      is_verified: true,
      avatar_url: picture || "",
    });

    await Cart.create({ user_id: user._id });
  }

  const token = signToken({ id: user._id, role: user.role });
  return { user: sanitizeUser(user), token };
};

const getMe = async (userId) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, "User not found");
  }
  return sanitizeUser(user);
};

const updateProfile = async (userId, data) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, "User not found");
  }

  if (data.name !== undefined) user.name = data.name;
  if (data.phone !== undefined) user.phone = data.phone;
  if (data.address !== undefined) user.address = data.address;
  if (data.city !== undefined) user.city = data.city;
  if (data.district !== undefined) user.district = data.district;
  if (data.ward !== undefined) user.ward = data.ward;
  if (data.street !== undefined) user.street = data.street;
  if (data.house_number !== undefined) user.house_number = data.house_number;
  if (data.avatar_url !== undefined) user.avatar_url = data.avatar_url;

  await user.save();
  return sanitizeUser(user);
};

const sanitizeUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  phone: user.phone,
  address: user.address || "",
  city: user.city || "",
  district: user.district || "",
  ward: user.ward || "",
  street: user.street || "",
  house_number: user.house_number || "",
  avatar_url: user.avatar_url || "",
  is_active: user.is_active,
  is_verified: user.is_verified || false,
  shipper_status: user.role === "shipper" ? user.shipper_status || "approved" : undefined,
  provider: user.provider || "local",
  createdAt: user.createdAt,
});

/* ── Dùng thử (demo): vào thẳng bằng tài khoản mẫu, không cần gõ mật khẩu ──
 * Chỉ hoạt động khi đặt DEMO_LOGIN_ENABLED=true. Không bao giờ cấp phiên admin.
 * Tài khoản có thể chỉ định bằng DEMO_BUYER_EMAIL / DEMO_SELLER_EMAIL / DEMO_SHIPPER_EMAIL;
 * bỏ trống thì tự chọn: người mua demo tự tạo, quán và tài xế lấy tài khoản đã duyệt đầu tiên. */
const DEMO_ROLES = ["buyer", "seller", "shipper"];
const DEMO_BUYER_DEFAULT_EMAIL = "demo.buyer@foodgo.vn";

const isDemoEnabled = () => String(process.env.DEMO_LOGIN_ENABLED || "").toLowerCase() === "true";

const demoStatus = () => ({ enabled: isDemoEnabled(), roles: isDemoEnabled() ? DEMO_ROLES : [] });

const findDemoUser = async (role) => {
  const email = (process.env[`DEMO_${role.toUpperCase()}_EMAIL`] || "").trim().toLowerCase();
  if (email) return User.findOne({ email, role });

  if (role === "buyer") {
    let user = await User.findOne({ email: DEMO_BUYER_DEFAULT_EMAIL, role: "buyer" });
    if (!user) {
      // Mật khẩu ngẫu nhiên không ai biết: tài khoản này chỉ vào được qua nút Dùng thử
      user = await User.create({
        name: "Khách dùng thử",
        email: DEMO_BUYER_DEFAULT_EMAIL,
        password_hash: await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 10),
        role: "buyer",
        is_verified: true,
      });
      await Cart.create({ user_id: user._id });
    }
    return user;
  }

  if (role === "seller") {
    const shop = await Shop.findOne({ status: "approved" }).sort({ createdAt: 1 });
    return shop ? User.findOne({ _id: shop.user_id, role: "seller" }) : null;
  }

  return User.findOne({
    role: "shipper",
    is_active: true,
    $or: [{ shipper_status: "approved" }, { shipper_status: { $exists: false } }],
  }).sort({ createdAt: 1 });
};

const loginDemo = async (role) => {
  if (!isDemoEnabled()) {
    throw new ApiError(404, "Tính năng dùng thử chưa được bật");
  }
  if (!DEMO_ROLES.includes(role)) {
    throw new ApiError(400, "Vai trò dùng thử không hợp lệ");
  }
  const user = await findDemoUser(role);
  if (!user || !user.is_active) {
    throw new ApiError(404, "Chưa có tài khoản dùng thử cho vai trò này");
  }
  const token = signToken({ id: user._id, role: user.role });
  return { user: sanitizeUser(user), token };
};

module.exports = {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  verifyEmail,
  loginWithGoogle,
  loginDemo,
  demoStatus,
};