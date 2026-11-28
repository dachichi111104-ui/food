import { Link } from "react-router-dom";
import { Compass } from "lucide-react";

const NotFound = () => (
  <div className="container" style={{ padding: "80px 24px", textAlign: "center" }}>
    <Compass size={56} style={{ margin: "0 auto 16px", opacity: 0.3 }} />
    <h1 style={{ fontSize: 26, marginBottom: 10 }}>Không tìm thấy trang</h1>
    <p className="text-muted" style={{ marginBottom: 24 }}>Đường dẫn không tồn tại hoặc đã được thay đổi.</p>
    <Link to="/" className="btn btn-primary">Về trang chủ</Link>
  </div>
);

export default NotFound;
