import { useState, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import { listAddresses, createAddress, updateAddress, deleteAddress, setDefaultAddress } from "../../services/address.service";
import AddressFields, { EMPTY_ADDRESS, joinAddress } from "../../components/AddressFields";
import { useSearchParams } from "react-router-dom";
import { User, CheckCircle2, Loader2, KeyRound, Upload, Plus, Trash2, Bookmark, Pencil, MapPin } from "lucide-react";

const PRESET_LABELS = ["Nhà", "Trường", "Công ty"];

const UserProfile = () => {
  const { user, setUser } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState(
    requestedTab === "addresses" && user?.role === "buyer" ? "addresses" : "info"
  ); // 'info' | 'addresses' | 'password'
  const [loading, setLoading] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });

  /* Saved Addresses list for Buyer */
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [showAddrModal, setShowAddrModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [addrError, setAddrError] = useState("");
  const [selectedLabelTab, setSelectedLabelTab] = useState("Nhà");
  const [customLabelInput, setCustomLabelInput] = useState("");
  const [addr, setAddr] = useState({ ...EMPTY_ADDRESS, recipient_name: "", recipient_phone: "" });

  const openAddressModal = (existing = null) => {
    setEditingId(existing?._id || null);
    setAddrError("");
    const label = existing?.label || "Nhà";
    setSelectedLabelTab(PRESET_LABELS.includes(label) ? label : "Khác");
    setCustomLabelInput(PRESET_LABELS.includes(label) ? "" : label);
    setAddr({
      ...EMPTY_ADDRESS,
      recipient_name: user?.name || "",
      recipient_phone: user?.phone || "",
      ...(existing || {}),
    });
    setShowAddrModal(true);
  };

  useEffect(() => {
    if (searchParams.get("add") === "1" && user?.role === "buyer") openAddressModal();
  }, []);

  /* Info Form */
  const [form, setForm] = useState({
    name: user?.name || "",
    phone: user?.phone || "",
    avatar_url: user?.avatar_url || "",
  });

  /* Password Form */
  const [pwForm, setPwForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const isBuyer = user?.role === "buyer";

  const fetchSavedAddresses = () => {
    if (!isBuyer) return;
    listAddresses()
      .then((res) => setSavedAddresses(res.addresses || []))
      .catch(() => {});
  };

  useEffect(() => {
    fetchSavedAddresses();
  }, [user]);

  useEffect(() => {
    if (user) {
      setForm({
        name: user.name || "",
        phone: user.phone || "",
        avatar_url: user.avatar_url || "",
      });
    }
  }, [user]);

  const handleAvatarFileSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAvatarUploading(true);
    setMsg({ type: "", text: "" });

    try {
      const formData = new FormData();
      formData.append("avatar", file);

      const res = await api.patch("/auth/me", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      setUser(res.data.user);
      setForm((prev) => ({ ...prev, avatar_url: res.data.user.avatar_url }));
      setMsg({ type: "success", text: "Đã cập nhật ảnh đại diện mới thành công!" });
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Tải ảnh đại diện thất bại" });
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMsg({ type: "", text: "" });
    try {
      const res = await api.patch("/auth/me", {
        name: form.name,
        phone: form.phone,
      });
      setUser(res.data.user);
      setMsg({ type: "success", text: "Cập nhật thông tin tài khoản thành công!" });
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Cập nhật thất bại" });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    setLoading(true);
    setAddrError("");

    const label = selectedLabelTab === "Khác" ? (customLabelInput.trim() || "Địa chỉ khác") : selectedLabelTab;
    const payload = {
      label,
      recipient_name: addr.recipient_name,
      recipient_phone: addr.recipient_phone,
      city: addr.city,
      district: addr.district,
      ward: addr.ward,
      street: addr.street,
      house_number: addr.house_number,
      latitude: addr.latitude ?? null,
      longitude: addr.longitude ?? null,
      full_address: joinAddress(addr),
    };

    try {
      if (editingId) await updateAddress(editingId, payload);
      else await createAddress(payload);
      setShowAddrModal(false);
      fetchSavedAddresses();
      setMsg({ type: "success", text: editingId ? "Đã cập nhật địa chỉ." : "Đã thêm địa chỉ giao hàng mới vào sổ địa chỉ!" });
    } catch (err) {
      setAddrError(err.response?.data?.message || "Lưu địa chỉ thất bại");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAddressItem = async () => {
    try {
      await deleteAddress(deleteTarget);
      fetchSavedAddresses();
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Xóa địa chỉ thất bại" });
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleSetDefaultAddressItem = async (addrId) => {
    try {
      await setDefaultAddress(addrId);
      fetchSavedAddresses();
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Không đặt được địa chỉ mặc định" });
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setMsg({ type: "error", text: "Xác nhận mật khẩu mới không khớp!" });
      return;
    }
    setLoading(true);
    setMsg({ type: "", text: "" });
    try {
      await api.post("/auth/change-password", {
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword,
      });
      setMsg({ type: "success", text: "Đổi mật khẩu thành công!" });
      setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      setMsg({ type: "error", text: err.response?.data?.message || "Đổi mật khẩu thất bại" });
    } finally {
      setLoading(false);
    }
  };

  if (!user) return null;

  return (
    <div style={{ background: "var(--color-bg)", minHeight: "75vh", padding: "40px 0 64px" }}>
      {deleteTarget && (
        <div className="logout-modal-overlay" onClick={() => setDeleteTarget(null)}>
          <div className="logout-modal" onClick={(e) => e.stopPropagation()}>
            <div className="logout-modal-icon"><Trash2 size={24} color="var(--color-danger)" /></div>
            <div className="logout-modal-title">Xóa địa chỉ này?</div>
            <p className="logout-modal-desc">Địa chỉ sẽ bị xóa khỏi sổ địa chỉ của bạn.</p>
            <div className="logout-modal-actions">
              <button className="btn btn-outline" onClick={() => setDeleteTarget(null)}>Hủy</button>
              <button className="btn btn-danger" onClick={handleDeleteAddressItem}>Xóa</button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Address Modal for Buyer */}
      {showAddrModal && isBuyer && (
        <div className="logout-modal-overlay" onClick={() => setShowAddrModal(false)}>
          <div className="logout-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 540, textAlign: "left" }}>
            <h3 style={{ fontSize: 18, marginBottom: 16 }}>
              {editingId ? "Sửa địa chỉ" : "Thêm địa chỉ mới vào Sổ địa chỉ"}
            </h3>

            <form onSubmit={handleSaveAddress} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {addrError && <div className="alert alert-error" style={{ fontSize: 13 }}>{addrError}</div>}

              <div className="field">
                <label>Đặt tên nhãn địa chỉ *</label>
                <div style={{ display: "flex", gap: 10, marginBottom: selectedLabelTab === "Khác" ? 10 : 0, flexWrap: "wrap" }}>
                  {[...PRESET_LABELS, "Khác"].map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      className={`btn ${selectedLabelTab === lbl ? "btn-primary" : "btn-outline"} btn-sm`}
                      onClick={() => setSelectedLabelTab(lbl)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {selectedLabelTab === "Khác" && (
                  <input
                    className="input"
                    placeholder="Nhập tên địa chỉ riêng (VD: Ký túc xá B...)"
                    value={customLabelInput}
                    maxLength={40}
                    onChange={(e) => setCustomLabelInput(e.target.value)}
                    required
                  />
                )}
              </div>

              <div className="form-row">
                <div className="field">
                  <label>Tên người nhận *</label>
                  <input className="input" value={addr.recipient_name} onChange={(e) => setAddr({ ...addr, recipient_name: e.target.value })} required />
                </div>
                <div className="field">
                  <label>SĐT người nhận *</label>
                  <input className="input" type="tel" value={addr.recipient_phone} pattern="\+?[0-9][0-9 .\-]{7,14}" title="Số điện thoại gồm 8-15 chữ số"
                    onChange={(e) => setAddr({ ...addr, recipient_phone: e.target.value })} required />
                </div>
              </div>

              <AddressFields value={addr} onChange={setAddr} />

              <div style={{ marginTop: 6, display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowAddrModal(false)}>Hủy</button>
                <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? "Đang lưu..." : "Lưu địa chỉ này"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="container" style={{ maxWidth: 880 }}>
        <h1 style={{ fontSize: "clamp(22px, 4vw, 28px)", marginBottom: 24, display: "flex", alignItems: "center", gap: 10 }}>
          <User size={26} color="var(--color-primary)" />
          Tài khoản của tôi ({user.role === "seller" ? "Chủ quán" : user.role === "shipper" ? "Tài xế" : user.role === "admin" ? "Quản trị viên" : "Người mua"})
        </h1>

        <div className="layout-profile">
          {/* Left Panel Sidebar */}
          <div className="card card-body" style={{ padding: 24 }}>
            <div style={{ textAlign: "center", marginBottom: 20 }}>
              <div className="profile-avatar" style={{ margin: "0 auto 14px", position: "relative" }}>
                {form.avatar_url ? (
                  <img src={form.avatar_url} alt={user.name} />
                ) : (
                  <User size={40} color="var(--color-muted)" />
                )}
                {avatarUploading && (
                  <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Loader2 size={24} className="spin" color="#fff" />
                  </div>
                )}
              </div>

              <label className="btn btn-outline btn-sm" style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer", marginBottom: 12 }}>
                <Upload size={13} /> Đổi ảnh từ máy
                <input type="file" accept="image/*" onChange={handleAvatarFileSelect} style={{ display: "none" }} />
              </label>

              <div style={{ fontWeight: 700, fontSize: 16 }}>{user.name}</div>
              <div style={{ fontSize: 12, color: "var(--color-muted)", marginTop: 2 }}>{user.email}</div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <button className={`btn ${activeTab === "info" ? "btn-primary" : "btn-ghost"}`} onClick={() => setActiveTab("info")} style={{ justifyContent: "flex-start", fontSize: 13.5 }}>
                <User size={15} /> Thông tin cá nhân
              </button>
              {isBuyer && (
                <button className={`btn ${activeTab === "addresses" ? "btn-primary" : "btn-ghost"}`} onClick={() => setActiveTab("addresses")} style={{ justifyContent: "flex-start", fontSize: 13.5 }}>
                  <Bookmark size={15} /> Sổ địa chỉ ({savedAddresses.length})
                </button>
              )}
              <button className={`btn ${activeTab === "password" ? "btn-primary" : "btn-ghost"}`} onClick={() => setActiveTab("password")} style={{ justifyContent: "flex-start", fontSize: 13.5 }}>
                <KeyRound size={15} /> Đổi mật khẩu
              </button>
            </div>
          </div>

          {/* Right Content */}
          <div className="card card-body">
            {msg.text && (
              <div className={`alert alert-${msg.type === "success" ? "success" : "error"}`} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 20 }}>
                {msg.type === "success" && <CheckCircle2 size={16} />}
                {msg.text}
              </div>
            )}

            {activeTab === "info" && (
              <form onSubmit={handleUpdateProfile} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <h3 style={{ fontSize: 17, margin: 0, paddingBottom: 10, borderBottom: "1px solid var(--color-border)" }}>Thông tin tài khoản</h3>
                <div className="field"><label>Họ và tên *</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
                <div className="form-row">
                  <div className="field"><label>Email (cố định)</label><input className="input" value={user.email} disabled style={{ opacity: 0.7, background: "var(--color-cream-mid)" }} /></div>
                  <div className="field"><label>Số điện thoại *</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required /></div>
                </div>

                <button type="submit" className="btn btn-primary" disabled={loading} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10 }}>
                  {loading ? <Loader2 size={16} className="spin" /> : "Lưu thay đổi"}
                </button>
              </form>
            )}

            {activeTab === "addresses" && isBuyer && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, paddingBottom: 10, borderBottom: "1px solid var(--color-border)" }}>
                  <h3 style={{ fontSize: 17, margin: 0 }}>Sổ địa chỉ giao hàng của tôi</h3>
                  <button className="btn btn-primary btn-sm" onClick={() => openAddressModal()} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Plus size={14} /> Thêm địa chỉ mới
                  </button>
                </div>

                {savedAddresses.length === 0 ? (
                  <div className="empty-state" style={{ padding: 32 }}>
                    <p className="text-muted">Bạn chưa lưu địa chỉ nào. Bấm nút phía trên để thêm [Nhà], [Trường], [Công ty].</p>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {savedAddresses.map((addr) => (
                      <div key={addr._id} style={{ padding: "14px 16px", borderRadius: "var(--radius-sm)", border: "1px solid var(--color-border)", background: addr.is_default ? "var(--color-primary-pale)" : "var(--color-white)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                            <span className="badge badge-gold" style={{ fontSize: 11 }}>{addr.label}</span>
                            <span style={{ fontWeight: 700, fontSize: 14 }}>{addr.recipient_name}</span>
                            <span className="text-muted" style={{ fontSize: 13 }}>({addr.recipient_phone})</span>
                            {addr.is_default && <span className="badge badge-success" style={{ fontSize: 10 }}>Mặc định</span>}
                          </div>
                          <div style={{ fontSize: 13, color: "var(--color-muted)", lineHeight: 1.5 }}>{addr.full_address}</div>
                          {addr.latitude != null && (
                            <div style={{ fontSize: 12, color: "var(--color-success)", display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                              <MapPin size={12} /> Đã ghim trên bản đồ
                            </div>
                          )}
                        </div>

                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          {!addr.is_default && (
                            <button className="btn btn-ghost btn-sm" onClick={() => handleSetDefaultAddressItem(addr._id)} style={{ fontSize: 12 }}>
                              Đặt mặc định
                            </button>
                          )}
                          <button title="Sửa địa chỉ" aria-label="Sửa địa chỉ" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-primary)" }} onClick={() => openAddressModal(addr)}>
                            <Pencil size={15} />
                          </button>
                          <button title="Xóa địa chỉ" aria-label="Xóa địa chỉ" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-danger)" }} onClick={() => setDeleteTarget(addr._id)}>
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "password" && (
              <form onSubmit={handleChangePassword} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <h3 style={{ fontSize: 17, margin: 0, paddingBottom: 10, borderBottom: "1px solid var(--color-border)" }}>Đổi mật khẩu</h3>
                <div className="field"><label>Mật khẩu hiện tại *</label><input type="password" className="input" value={pwForm.currentPassword} onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })} required /></div>
                <div className="field"><label>Mật khẩu mới *</label><input type="password" className="input" placeholder="Tối thiểu 6 ký tự" value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} required /></div>
                <div className="field"><label>Xác nhận mật khẩu mới *</label><input type="password" className="input" value={pwForm.confirmPassword} onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })} required /></div>
                <button type="submit" className="btn btn-primary" disabled={loading} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10 }}>
                  {loading ? <Loader2 size={16} className="spin" /> : "Đổi mật khẩu"}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default UserProfile;
