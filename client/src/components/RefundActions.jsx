import { useState } from "react";
import { RotateCcw, CheckCircle2, CreditCard } from "lucide-react";
import { markRefunding, markRefunded, refundViaVnpay } from "../services/admin.service";

/** Hoàn tiền theo trạng thái đơn: tự động qua VNPay (đơn VNPay) hoặc xác nhận thủ công */
const RefundActions = ({ shopOrderId, status, paymentMethod, onDone, onError }) => {
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [confirmGateway, setConfirmGateway] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (action) => {
    setBusy(true);
    onError?.("");
    try {
      await action();
      setAsking(false);
      setNote("");
      onDone?.();
    } catch (err) {
      onError?.(err.response?.data?.message || "Thao tác hoàn tiền thất bại");
    } finally {
      setBusy(false);
      setConfirmGateway(false);
    }
  };

  const buttonStyle = { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, whiteSpace: "nowrap" };

  if (["COMPLETED", "DELIVERED"].includes(status)) {
    return (
      <button type="button" className="btn btn-outline btn-sm" disabled={busy} style={buttonStyle}
        onClick={() => run(() => markRefunding(shopOrderId))}>
        <RotateCcw size={13} /> Mở hoàn tiền
      </button>
    );
  }

  if (status !== "REFUNDING") return null;

  if (asking) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => markRefunded(shopOrderId, note.trim()));
        }}
        style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
      >
        <input className="input" autoFocus required placeholder="Ghi chú hoàn tiền (mã giao dịch...)" value={note}
          onChange={(e) => setNote(e.target.value)} style={{ fontSize: 12, padding: "6px 10px", minWidth: 180, width: "auto" }} />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !note.trim()} style={buttonStyle}>Lưu</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(false)} style={buttonStyle}>Hủy</button>
      </form>
    );
  }

  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      {paymentMethod === "VNPAY" && (
        // Gửi lệnh hoàn tiền thật sang VNPay nên cần bấm 2 lần
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} style={buttonStyle}
          onClick={() => (confirmGateway ? run(() => refundViaVnpay(shopOrderId)) : setConfirmGateway(true))}>
          <CreditCard size={13} /> {busy ? "Đang gửi VNPay..." : confirmGateway ? "Bấm lần nữa để hoàn" : "Hoàn qua VNPay"}
        </button>
      )}
      <button type="button" className="btn btn-outline btn-sm" disabled={busy} style={buttonStyle} onClick={() => setAsking(true)}>
        <CheckCircle2 size={13} /> Đã hoàn thủ công
      </button>
    </span>
  );
};

export default RefundActions;
