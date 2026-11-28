/**
 * Môi trường kiểm thử: database tạm trên máy, không gửi email / thông báo / ảnh ra ngoài.
 * Phải được require TRƯỚC khi nạp bất kỳ mã nào của ứng dụng.
 *
 * MongoDB: dùng TEST_MONGODB_URI (replica set trên máy) nếu có; nếu không thì tự chạy
 * một mongod tạm bằng MONGOD_PATH hoặc bản MongoDB đã cài.
 */
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const SERVER_DIR = path.join(__dirname, "..", "..");

Object.assign(process.env, {
  NODE_ENV: "test",
  JWT_SECRET: "test-jwt-secret",
  JWT_EXPIRES_IN: "1d",
  CLIENT_URL: "http://localhost:5173",
  EMAIL_HOST: "127.0.0.1",
  EMAIL_PORT: "1",
  EMAIL_USER: "test@localhost",
  EMAIL_PASS: "unused",
  EMAIL_FROM: "test@localhost",
  BREVO_API_KEY: "",
  CLOUDINARY_CLOUD_NAME: "test",
  CLOUDINARY_API_KEY: "test",
  CLOUDINARY_API_SECRET: "test",
  IMAGE_STORAGE: "inline",
  PUSH_DISABLED: "1",
  VNPAY_TMN_CODE: "TESTCODE",
  VNPAY_HASH_SECRET: "test-vnpay-secret",
  VNPAY_RETURN_URL: "http://localhost:5000/api/payments/vnpay/return",
  VNPAY_URL: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
  VNPAY_API_URL: "http://127.0.0.1:1/disabled",
  MAX_ACTIVE_SHIPMENTS: "3",
});

const LOCAL_URI = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const findMongod = () => {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  const root = "C:/Program Files/MongoDB/Server";
  if (fs.existsSync(root)) {
    const versions = fs.readdirSync(root).sort((a, b) => parseFloat(b) - parseFloat(a));
    for (const v of versions) {
      const candidate = `${root}/${v}/bin/mongod.exe`;
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return "mongod";
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const startMongo = async () => {
  if (process.env.TEST_MONGODB_URI) {
    if (!LOCAL_URI.test(process.env.TEST_MONGODB_URI)) {
      throw new Error("TEST_MONGODB_URI phải là database trên máy (kiểm thử sẽ xoá dữ liệu)");
    }
    process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
    return async () => {};
  }

  const port = await freePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), "foodgo-test-db-"));
  const child = spawn(
    findMongod(),
    ["--dbpath", dbPath, "--port", String(port), "--bind_ip", "127.0.0.1", "--replSet", "rs0"],
    { stdio: "ignore" }
  );
  const failed = new Promise((_, reject) => {
    child.once("error", () =>
      reject(new Error("Không chạy được mongod. Cài MongoDB hoặc đặt MONGOD_PATH / TEST_MONGODB_URI."))
    );
  });

  const mongoose = require("mongoose");
  const admin = await Promise.race([
    failed,
    mongoose
      .createConnection(`mongodb://127.0.0.1:${port}/admin?directConnection=true`, { serverSelectionTimeoutMS: 30000 })
      .asPromise(),
  ]);
  await admin.db.admin().command({
    replSetInitiate: { _id: "rs0", members: [{ _id: 0, host: `127.0.0.1:${port}` }] },
  });
  for (let i = 0; i < 80; i++) {
    if ((await admin.db.admin().command({ hello: 1 })).isWritablePrimary) break;
    await sleep(250);
  }
  await admin.close();
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/foodgo_test?replicaSet=rs0`;

  return async () => {
    await new Promise((resolve) => {
      child.once("exit", resolve);
      child.kill();
    });
    fs.rmSync(dbPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
};

const seed = () => {
  if (!LOCAL_URI.test(process.env.MONGODB_URI)) throw new Error("Chỉ seed database trên máy");
  const result = spawnSync(process.execPath, ["seed.js"], { cwd: SERVER_DIR, env: process.env, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Seed thất bại: ${result.stderr || result.stdout}`);
};

module.exports = { startMongo, seed, sleep };
