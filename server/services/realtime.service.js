/**
 * Đẩy sự kiện thời gian thực tới trình duyệt bằng Server-Sent Events.
 * Kết nối được giữ trong bộ nhớ nên chỉ đúng khi chạy 1 tiến trình server.
 */
const clients = new Map(); // userId -> Set<res>
const MAX_PER_USER = 5;

const write = (res, event, data) => {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
};

const addClient = (userId, res) => {
  const key = String(userId);
  if (!clients.has(key)) clients.set(key, new Set());
  const set = clients.get(key);
  // Giới hạn số tab đồng thời của một người
  if (set.size >= MAX_PER_USER) {
    const oldest = set.values().next().value;
    set.delete(oldest);
    oldest.end();
  }
  set.add(res);
  return () => {
    set.delete(res);
    if (!set.size) clients.delete(key);
  };
};

const publish = (userIds, event, data) => {
  const unique = new Set([].concat(userIds).filter(Boolean).map(String));
  for (const id of unique) {
    clients.get(id)?.forEach((res) => write(res, event, data));
  }
};

module.exports = { addClient, publish, write };
