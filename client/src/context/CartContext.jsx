import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useAuth } from "./AuthContext";
import { getCart } from "../services/cart.service";

const CartContext = createContext(null);

export const CartProvider = ({ children }) => {
  const { user } = useAuth();
  const [cartCount, setCartCount] = useState(0);
  const [cartShops, setCartShops] = useState([]); // các quán đang có món trong giỏ

  const refreshCartCount = useCallback(async () => {
    if (!user || user.role !== "buyer") {
      setCartCount(0);
      setCartShops([]);
      return;
    }
    try {
      const cart = await getCart();
      const items = cart.items || [];
      setCartCount(items.reduce((sum, item) => sum + (item.quantity || 0), 0));
      const shops = new Map(items.filter((i) => i.shop).map((i) => [i.shop.id, i.shop.name]));
      setCartShops([...shops].map(([id, name]) => ({ id, name })));
    } catch {
      setCartCount(0);
      setCartShops([]);
    }
  }, [user]);

  useEffect(() => {
    refreshCartCount();
  }, [refreshCartCount]);

  return (
    <CartContext.Provider value={{ cartCount, cartShops, refreshCartCount }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => useContext(CartContext);
