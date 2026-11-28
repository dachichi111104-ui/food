/** Sự kiện thời gian thực, thông báo trong ứng dụng và đăng ký thông báo đẩy */
const express = require("express");
const authenticate = require("../middlewares/auth.middleware");
const realtime = require("../services/realtime.service");
const notifications = require("../services/notification.service");
const push = require("../services/push.service");

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    next(err);
  }
};

const events = express.Router();
// Token gửi qua header (client đọc luồng bằng fetch), không đưa lên URL
events.get("/", authenticate, (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  realtime.write(res, "ready", { at: Date.now() });
  const remove = realtime.addClient(req.user.id, res);
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 25000);
  req.on("close", () => {
    clearInterval(heartbeat);
    remove();
  });
});

const notificationRouter = express.Router();
notificationRouter.use(authenticate);
notificationRouter.get("/", handle(async (req, res) => res.json(await notifications.list(req.user.id))));
notificationRouter.patch("/read-all", handle(async (req, res) => {
  await notifications.markAllRead(req.user.id);
  res.json({ unread: 0 });
}));

const pushRouter = express.Router();
pushRouter.use(authenticate);
pushRouter.get("/public-key", handle(async (req, res) => res.json({ publicKey: await push.getPublicKey() })));
pushRouter.post("/subscribe", handle(async (req, res) => {
  await push.subscribe(req.user.id, req.body.subscription);
  res.status(201).json({ ok: true });
}));
pushRouter.post("/unsubscribe", handle(async (req, res) => {
  await push.unsubscribe(req.user.id, req.body.endpoint);
  res.json({ ok: true });
}));

module.exports = { events, notificationRouter, pushRouter };
