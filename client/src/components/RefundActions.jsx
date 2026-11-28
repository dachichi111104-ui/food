import { useState } from "react";
import { RotateCcw, CheckCircle2 } from "lucide-react";
import { markRefunding, markRefunded } from "../services/admin.service";

/** Nút hoàn tiền thủ công của Admin theo trạng thái đơn */
const RefundActions = ({ shopOrderId, status, onDone, onError }) => {
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (action) => {
    setBusy(true);
    try {
      await action();
      setAsking(false);
      setNote("");
      onDone?.();
    } catch (err) {
      onError?.(err.response?.data?.message || "Thao tác hoàn tiền thất bại");
    } finally {
      setBusy(false);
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

  if (!asking) {
    return (
      <button type="button" className="btn btn-primary btn-sm" style={buttonStyle} onClick={() => setAsking(true)}>
        <CheckCircle2 size={13} /> Xác nhận đã hoàn
      </button>
    );
  }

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
};

export default RefundActions;
