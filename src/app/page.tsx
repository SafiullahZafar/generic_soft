"use client";

import {
  Activity,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  CreditCard,
  Download,
  Ellipsis,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Minus,
  Package,
  Plus,
  Printer,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { FormEvent, useCallback, useMemo, useState } from "react";

type Product = {
  id: number;
  sku?: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  emoji: string;
};

type Order = {
  id: string;
  dbId?: string;
  timestamp?: string;
  date: string;
  items: { name: string; quantity: number; price: number }[];
  total: number;
  payment: "Cash" | "Card";
  status: "Completed" | "Refunded";
};

type ApiProduct = {
  id: number;
  sku: string;
  name: string;
  price: string | number;
  stock: number;
  image: string | null;
  category: { name: string };
};

type ApiOrder = {
  id: string;
  orderNumber: string;
  createdAt: string;
  items: { productName: string; quantity: number; unitPrice: string | number }[];
  total: string | number;
  paymentMethod: "CASH" | "CARD";
  status: "COMPLETED" | "REFUNDED";
};

type ApiReport = {
  summary: { orders: number; grossRevenue: number; estimatedProfit: number };
  products: { name: string; category: string; unitsSold: number; revenue: number; estimatedProfit: number }[];
  categories: { category: string; unitsSold: number; revenue: number }[];
  salesByDay: Record<string, number>;
};

type Page = "Dashboard" | "Sales" | "Products" | "Orders" | "Reports" | "Settings";

const initialProducts: Product[] = [
  { id: 1, sku: "NS-HOME-001", name: "Ceramic pour-over set", category: "Home", price: 42, stock: 18, emoji: "☕" },
  { id: 2, sku: "NS-ACC-001", name: "Everyday tote bag", category: "Accessories", price: 28, stock: 7, emoji: "👜" },
  { id: 3, sku: "NS-HOME-002", name: "Linen table runner", category: "Home", price: 36, stock: 24, emoji: "🪡" },
  { id: 4, sku: "NS-WELL-001", name: "Botanical candle", category: "Wellness", price: 22, stock: 4, emoji: "🕯️" },
  { id: 5, sku: "NS-HOME-003", name: "Stoneware mug", category: "Home", price: 18, stock: 31, emoji: "🍵" },
  { id: 6, sku: "NS-STAT-001", name: "Daily journal", category: "Stationery", price: 16, stock: 12, emoji: "📔" },
  { id: 7, sku: "NS-ACC-002", name: "Woven market basket", category: "Accessories", price: 54, stock: 9, emoji: "🧺" },
  { id: 8, sku: "NS-WELL-002", name: "Essential oil blend", category: "Wellness", price: 24, stock: 0, emoji: "🌿" },
];

const seededOrders: Order[] = [
  { id: "ORD-2048", date: "Today, 10:42 AM", items: [{ name: "Ceramic pour-over set", quantity: 1, price: 42 }, { name: "Stoneware mug", quantity: 2, price: 18 }], total: 78.62, payment: "Card", status: "Completed" },
  { id: "ORD-2047", date: "Today, 10:18 AM", items: [{ name: "Everyday tote bag", quantity: 1, price: 28 }], total: 30.24, payment: "Cash", status: "Completed" },
  { id: "ORD-2046", date: "Today, 9:56 AM", items: [{ name: "Linen table runner", quantity: 1, price: 36 }, { name: "Botanical candle", quantity: 1, price: 22 }], total: 62.64, payment: "Card", status: "Completed" },
  { id: "ORD-2045", date: "Today, 9:24 AM", items: [{ name: "Daily journal", quantity: 2, price: 16 }], total: 34.56, payment: "Cash", status: "Completed" },
  { id: "ORD-2044", date: "Today, 8:51 AM", items: [{ name: "Woven market basket", quantity: 1, price: 54 }], total: 58.32, payment: "Card", status: "Completed" },
];

const salesSeries = [
  { name: "Mon", sales: 248 }, { name: "Tue", sales: 382 }, { name: "Wed", sales: 316 },
  { name: "Thu", sales: 478 }, { name: "Fri", sales: 405 }, { name: "Sat", sales: 612 },
  { name: "Sun", sales: 524 },
];
const categorySeries = [
  { name: "Home", value: 44, color: "#D2FF4C" },
  { name: "Accessories", value: 26, color: "#AEB0A8" },
  { name: "Wellness", value: 18, color: "#D8D9D3" },
  { name: "Stationery", value: 12, color: "#ECEDE8" },
];
const money = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
const fromApiProduct = (product: ApiProduct): Product => ({
  id: product.id,
  sku: product.sku,
  name: product.name,
  category: product.category.name,
  price: Number(product.price),
  stock: product.stock,
  emoji: product.image ?? "📦",
});
const fromApiOrder = (order: ApiOrder): Order => ({
  id: order.orderNumber,
  dbId: order.id,
  timestamp: order.createdAt,
  date: new Date(order.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
  items: order.items.map((item) => ({ name: item.productName, quantity: item.quantity, price: Number(item.unitPrice) })),
  total: Number(order.total),
  payment: order.paymentMethod === "CASH" ? "Cash" : "Card",
  status: order.status === "REFUNDED" ? "Refunded" : "Completed",
});

function Avatar({ initials = "JD", small = false }: { initials?: string; small?: boolean }) {
  return <span className={`avatar ${small ? "avatar-small" : ""}`}>{initials}</span>;
}

function SectionTitle({ eyebrow, title, action }: { eyebrow: string; title: string; action?: React.ReactNode }) {
  return (
    <div className="section-title">
      <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></div>
      {action}
    </div>
  );
}

function Modal({ title, children, onClose, wide = false }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </section>
    </div>
  );
}

export default function Home() {
  const [page, setPage] = useState<Page>("Dashboard");
  const [products, setProducts] = useState(initialProducts);
  const [orders, setOrders] = useState(seededOrders);
  const [totalOrderCount, setTotalOrderCount] = useState(137);
  const [cart, setCart] = useState<{ product: Product; quantity: number }[]>([]);
  const [category, setCategory] = useState("All items");
  const [productSearch, setProductSearch] = useState("");
  const [tableSearch, setTableSearch] = useState("");
  const [chartPeriod, setChartPeriod] = useState("This week");
  const [reportPeriod, setReportPeriod] = useState("7 days");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [databaseConnected, setDatabaseConnected] = useState(false);
  const [loginEmail, setLoginEmail] = useState("admin@northstar.local");
  const [loginPassword, setLoginPassword] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [processingSale, setProcessingSale] = useState(false);
  const [reportData, setReportData] = useState<ApiReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [discount, setDiscount] = useState(0);
  const [payment, setPayment] = useState<"Card" | "Cash">("Card");
  const [dialog, setDialog] = useState<"product" | "checkout" | "receipt" | "order" | "refund" | "delete-product" | "delete-order" | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [notice, setNotice] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftCategory, setDraftCategory] = useState("Home");
  const [draftPrice, setDraftPrice] = useState("");
  const [draftStock, setDraftStock] = useState("");
  const [formError, setFormError] = useState("");

  const categories = useMemo(() => ["All items", ...Array.from(new Set(products.map((product) => product.category)))], [products]);
  const cartSubtotal = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
  const tax = Math.max(0, cartSubtotal - discount) * 0.08;
  const cartTotal = Math.max(0, cartSubtotal - discount) + tax;
  const lowStock = products.filter((product) => product.stock > 0 && product.stock <= 8).length;
  const visibleProducts = products.filter((product) =>
    (category === "All items" || product.category === category) &&
    product.name.toLowerCase().includes(productSearch.toLowerCase()),
  );
  const filteredOrders = orders.filter((order) => `${order.id} ${order.payment} ${order.status}`.toLowerCase().includes(tableSearch.toLowerCase()));
  const completedOrders = orders.filter((order) => order.status === "Completed");
  const todayOrders = completedOrders.filter((order) => order.timestamp
    ? new Date(order.timestamp).toDateString() === new Date().toDateString()
    : order.date.startsWith("Today"));
  const todaySales = todayOrders.reduce((sum, order) => sum + order.total, 0);
  const recentOrderRevenue = completedOrders.reduce((sum, order) => sum + order.total, 0);
  const reportSalesSeries = reportData ? Object.entries(reportData.salesByDay).map(([name, sales]) => ({ name: name.slice(5), sales })) : salesSeries;
  const reportProductRows = reportData?.products ?? products.slice(0, 5).map((product, index) => {
    const unitsSold = [42, 36, 29, 24, 21][index];
    const revenue = product.price * unitsSold;
    return { name: product.name, category: product.category, unitsSold, revenue, estimatedProfit: revenue * 0.38 };
  });
  const reportCategoryRows = reportData?.categories ?? categorySeries.map((item) => ({
    category: item.name,
    unitsSold: Math.round((item.value / 100) * (completedOrders.length + 126)),
    revenue: ((item.value / 100) * (todaySales + 2846)),
  }));
  const reportRevenue = reportData?.summary.grossRevenue ?? todaySales + 2846;
  const reportOrderCount = reportData?.summary.orders ?? completedOrders.length + 126;
  const reportProfit = reportData?.summary.estimatedProfit ?? reportRevenue * 0.38;
  const addNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3200);
  };

  function navigate(nextPage: Page) {
    setPage(nextPage);
    setMobileMenu(false);
    if (nextPage === "Reports" && databaseConnected) void loadReportData(reportPeriod, reportFrom, reportTo);
  }

  const loadReportData = useCallback(async (selectedPeriod: string, fromDate: string, toDate: string) => {
    if (!databaseConnected) return;
    setReportLoading(true);
    setReportError("");
    try {
      const end = new Date();
      const start = new Date(end);
      if (selectedPeriod === "Today") start.setHours(0, 0, 0, 0);
      else if (selectedPeriod === "7 days") start.setDate(start.getDate() - 6);
      else if (selectedPeriod === "30 days") start.setDate(start.getDate() - 29);
      else {
        if (!fromDate || !toDate) throw new Error("Choose both dates for a custom report.");
        const from = new Date(`${fromDate}T00:00:00`);
        const to = new Date(`${toDate}T23:59:59`);
        if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
          throw new Error("Choose a valid date range.");
        }
        start.setTime(from.getTime());
        end.setTime(to.getTime());
      }
      const query = new URLSearchParams({ from: start.toISOString(), to: end.toISOString() });
      const response = await fetch(`/api/reports?${query}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Unable to load sales report.");
      setReportData(body as ApiReport);
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "Unable to load sales report.");
    } finally {
      setReportLoading(false);
    }
  }, [databaseConnected]);

  async function connectToDatabase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setConnecting(true);
    setConnectionError("");
    try {
      const login = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const loginBody = await login.json();
      if (!login.ok) throw new Error(loginBody.error ?? "Unable to sign in.");
      const [productResponse, orderResponse] = await Promise.all([fetch("/api/products"), fetch("/api/orders?limit=100")]);
      const productBody = await productResponse.json();
      const orderBody = await orderResponse.json();
      if (!productResponse.ok) throw new Error(productBody.error ?? "Unable to load products.");
      if (!orderResponse.ok) throw new Error(orderBody.error ?? "Unable to load orders.");
      setProducts((productBody.products as ApiProduct[]).map(fromApiProduct));
      setOrders((orderBody.orders as ApiOrder[]).map(fromApiOrder));
      setTotalOrderCount(orderBody.totalCount as number);
      setDatabaseConnected(true);
      setLoginPassword("");
      addNotice("Connected to your MySQL database.");
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "Unable to connect to the database.");
    } finally {
      setConnecting(false);
    }
  }

  async function disconnectDatabase() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Unable to end the database session.");
      setDatabaseConnected(false);
      setProducts(initialProducts);
      setOrders(seededOrders);
      setTotalOrderCount(137);
      setReportData(null);
      addNotice("Disconnected. Showing sample data.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  async function deleteProduct(product: Product) {
    try {
      if (databaseConnected) {
        const response = await fetch(`/api/products/${product.id}`, { method: "DELETE" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to delete product.");
      }
      setProducts((current) => current.filter((item) => item.id !== product.id));
      setDialog(null);
      addNotice("Product deleted.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete product.");
    }
  }

  async function refundOrder(order: Order) {
    try {
      if (databaseConnected) {
        if (!order.dbId) throw new Error("This order is missing its database id.");
        const response = await fetch(`/api/orders/${order.dbId}`, { method: "POST" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to refund order.");
      }
      setOrders((current) => current.map((item) => item.id === order.id ? { ...item, status: "Refunded" } : item));
      setProducts((current) => current.map((product) => {
        const refunded = order.items.find((item) => item.name === product.name);
        return refunded ? { ...product, stock: product.stock + refunded.quantity } : product;
      }));
      setSelectedOrder({ ...order, status: "Refunded" });
      setDialog("order");
      addNotice("Order refunded and inventory restored.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to refund order.");
    }
  }

  async function deleteOrder(order: Order) {
    try {
      if (databaseConnected) {
        if (!order.dbId) throw new Error("This order is missing its database id.");
        const response = await fetch(`/api/orders/${order.dbId}`, { method: "DELETE" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to delete order.");
      }
      if (order.status === "Completed") {
        setProducts((current) => current.map((product) => {
          const item = order.items.find((orderItem) => orderItem.name === product.name);
          return item ? { ...product, stock: product.stock + item.quantity } : product;
        }));
      }
      setOrders((current) => current.filter((item) => item.id !== order.id));
      setTotalOrderCount((current) => Math.max(0, current - 1));
      setDialog(null);
      addNotice("Order deleted.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete order.");
    }
  }

  function addToCart(product: Product) {
    if (product.stock < 1) {
      addNotice("This item is out of stock.");
      return;
    }
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing && existing.quantity >= product.stock) {
        addNotice("You’ve reached the available stock for this item.");
        return current;
      }
      return existing
        ? current.map((line) => line.product.id === product.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { product, quantity: 1 }];
    });
  }

  function updateQuantity(productId: number, change: number) {
    setCart((current) => current.flatMap((line) => {
      if (line.product.id !== productId) return [line];
      const quantity = line.quantity + change;
      if (quantity < 1) return [];
      if (quantity > line.product.stock) {
        addNotice("You’ve reached the available stock for this item.");
        return [line];
      }
      return [{ ...line, quantity }];
    }));
  }

  function startProductEdit(product: Product | null) {
    setEditingProduct(product);
    setDraftName(product?.name ?? "");
    setDraftCategory(product?.category ?? "Home");
    setDraftPrice(product ? String(product.price) : "");
    setDraftStock(product ? String(product.stock) : "");
    setFormError("");
    setDialog("product");
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const price = Number(draftPrice);
    const stock = Number(draftStock);
    if (!draftName.trim() || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
      setFormError("Enter a product name, a price above zero, and a whole-number stock quantity.");
      return;
    }
    if (databaseConnected) {
      try {
        const response = await fetch(editingProduct ? `/api/products/${editingProduct.id}` : "/api/products", {
          method: editingProduct ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sku: editingProduct?.sku ?? `NS-NEW-${Date.now()}`,
            name: draftName.trim(),
            category: draftCategory,
            price,
            stock,
            image: editingProduct?.emoji ?? "📦",
          }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to save product.");
        const saved = fromApiProduct(body.product as ApiProduct);
        setProducts((current) => editingProduct
          ? current.map((product) => product.id === editingProduct.id ? saved : product)
          : [...current, saved]);
        setDialog(null);
        addNotice(editingProduct ? "Product updated." : "Product added.");
      } catch (error) {
        setFormError(error instanceof Error ? error.message : "Unable to save product.");
      }
      return;
    }
    if (editingProduct) {
      setProducts((current) => current.map((product) => product.id === editingProduct.id
        ? { ...product, name: draftName.trim(), category: draftCategory, price, stock }
        : product));
      addNotice("Product updated.");
    } else {
      setProducts((current) => [...current, { id: Math.max(0, ...current.map((product) => product.id)) + 1, name: draftName.trim(), category: draftCategory, price, stock, emoji: "📦" }]);
      addNotice("Product added.");
    }
    setDialog(null);
  }

  async function completeCheckout() {
    if (cart.length === 0 || processingSale) return;
    setProcessingSale(true);
    let order: Order;
    if (databaseConnected) {
      try {
        const response = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paymentMethod: payment.toUpperCase(),
            discount,
            items: cart.map(({ product, quantity }) => ({ productId: product.id, quantity })),
          }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to complete sale.");
        order = fromApiOrder(body.order as ApiOrder);
      } catch (error) {
        setProcessingSale(false);
        addNotice(error instanceof Error ? error.message : "Unable to complete sale.");
        return;
      }
    } else {
      order = {
        id: `ORD-${2049 + orders.length - seededOrders.length}`,
        date: `Today, ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`,
        items: cart.map(({ product, quantity }) => ({ name: product.name, quantity, price: product.price })),
        total: cartTotal,
        payment,
        status: "Completed",
      };
    }
    setProducts((current) => current.map((product) => {
      const sold = cart.find((line) => line.product.id === product.id);
      return sold ? { ...product, stock: product.stock - sold.quantity } : product;
    }));
    setOrders((current) => [order, ...current]);
    setTotalOrderCount((current) => current + 1);
    setSelectedOrder(order);
    setCart([]);
    setDiscount(0);
    setProcessingSale(false);
    setDialog("receipt");
  }

  function exportCsv() {
    const rows = [["Order", "Date", "Items", "Total", "Payment", "Status"], ...filteredOrders.map((order) => [
      order.id, order.date, order.items.map((item) => `${item.quantity}x ${item.name}`).join("; "), order.total.toFixed(2), order.payment, order.status,
    ])];
    const csv = rows.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "northstar-sales-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportReportCsv() {
    const rows = [
      ["Product", "Category", "Units sold", "Revenue", "Estimated profit"],
      ...reportProductRows.map((product) => [
        product.name, product.category, String(product.unitsSold), product.revenue.toFixed(2), product.estimatedProfit.toFixed(2),
      ]),
    ];
    const csv = rows.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "northstar-product-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const navItems: { name: Page; icon: typeof LayoutDashboard; section: string }[] = [
    { name: "Dashboard", icon: LayoutDashboard, section: "OVERVIEW" },
    { name: "Sales", icon: ShoppingBag, section: "WORKSPACE" },
    { name: "Products", icon: Package, section: "WORKSPACE" },
    { name: "Orders", icon: FileText, section: "WORKSPACE" },
    { name: "Reports", icon: BarChart3, section: "MANAGE" },
    { name: "Settings", icon: Settings, section: "MANAGE" },
  ];

  function renderNavigation(mobile = false) {
    const shown = mobile ? navItems.filter((item) => item.name !== "Orders") : navItems;
    return shown.map((item, index) => {
      const previous = shown[index - 1];
      const Icon = item.icon;
      return <div key={item.name}>
        {!mobile && item.section !== previous?.section && <p className={`nav-section ${index ? "nav-section-spaced" : ""}`}>{item.section}</p>}
        <button className={`nav-item ${page === item.name ? "nav-item-active" : ""} ${mobile ? "mobile-nav-item" : ""}`} onClick={() => navigate(item.name)}>
          <Icon size={18} strokeWidth={1.8} /><span>{item.name}</span>
          {item.name === "Products" && <span className="nav-count">{products.length}</span>}
        </button>
      </div>;
    });
  }

  function renderOrdersTable(rows: Order[]) {
    return <div className="table-scroll"><table className="data-table">
      <thead><tr><th>ORDER</th><th>DATE & TIME</th><th>ITEMS</th><th>PAYMENT</th><th>AMOUNT</th><th>STATUS</th><th></th></tr></thead>
      <tbody>{rows.map((order) => <tr key={order.id}>
        <td><button className="order-link" onClick={() => { setSelectedOrder(order); setDialog("order"); }}>{order.id}</button></td>
        <td className="muted-cell">{order.date}</td>
        <td>{order.items.reduce((sum, item) => sum + item.quantity, 0)} items</td>
        <td><span className="payment-chip">{order.payment === "Cash" ? <Banknote size={14} /> : <CreditCard size={14} />}{order.payment}</span></td>
        <td className="amount-cell">{money(order.total)}</td>
        <td><span className={`status-pill ${order.status === "Refunded" ? "status-muted" : ""}`}><span />{order.status}</span></td>
        <td><button className="icon-button tiny" aria-label={`View ${order.id}`} onClick={() => { setSelectedOrder(order); setDialog("order"); }}><Ellipsis size={17} /></button></td>
      </tr>)}</tbody>
    </table>{rows.length === 0 && <div className="empty-state"><ShoppingBag size={24} /><strong>No orders found</strong><span>Try a different search or make a sale.</span></div>}</div>;
  }

  return (
    <main className="app-shell">
      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <button className="brand-lockup" onClick={() => navigate("Dashboard")} aria-label="Northstar home">
          <span className="brand-mark"><Sparkles size={18} fill="currentColor" /></span><span className="brand-name">northstar<span>.</span></span>
        </button>
        <div className="store-switcher"><span className="store-icon">N</span><span className="store-copy"><strong>Northstar Goods</strong><small>Downtown store</small></span><ChevronDown size={15} /></div>
        <nav className="sidebar-nav">{renderNavigation()}</nav>
        <div className="sidebar-bottom">
          <div className="help-card"><span className="help-icon"><CircleHelp size={17} /></span><div><strong>Need a hand?</strong><small>Visit our help center</small></div><ChevronRight size={15} /></div>
          <div className="profile-row"><Avatar /><span className="profile-copy"><strong>Jamie Davis</strong><small>Store manager</small></span><button className="icon-button profile-more" aria-label="Profile options"><Ellipsis size={18} /></button></div>
        </div>
      </aside>
      {mobileMenu && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-toggle" onClick={() => setMobileMenu(true)} aria-label="Open navigation"><Menu size={20} /></button><div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{page}</strong></div></div>
          <div className="topbar-right"><span className="store-open"><span />Store open</span><span className="topbar-divider" /><button className="date-button"><CalendarDays size={15} /><span>Dec 19, 2026</span></button><button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button><Avatar small /></div>
        </header>
        <div className="page-content">
          {page === "Dashboard" && <div className="dashboard-page">
            <SectionTitle eyebrow="SATURDAY, DECEMBER 19, 2026" title="Good morning, Jamie ✨" action={<button className="button button-outline" onClick={() => navigate("Reports")}><Download size={15} />Export report</button>} />
            <div className="stats-grid">
              <article className="stat-card stat-card-primary"><div className="stat-heading"><span>Today’s sales</span><span className="stat-icon dark-stat-icon"><Wallet size={17} /></span></div><div className="stat-value">{money(todaySales)}</div><div className="stat-foot"><span className="growth-tag"><ArrowUpRight size={13} />12.8%</span><span>vs. last Saturday</span><span className="stat-period">Today <ChevronDown size={13} /></span></div><div className="stat-sparkline"><svg viewBox="0 0 180 38" preserveAspectRatio="none"><path d="M0 30 C16 27 17 20 30 25 S52 29 62 17 S82 24 95 14 S112 23 126 12 S145 17 155 7 S171 12 180 2" /></svg></div></article>
              <article className="stat-card"><div className="stat-heading"><span>Total orders</span><span className="stat-icon"><ShoppingCart size={17} /></span></div><div className="stat-value">{String(databaseConnected ? totalOrderCount : completedOrders.length + 132).padStart(3, "0")}</div><div className="stat-foot"><span className="growth-tag growth-neutral"><ArrowUpRight size={13} />8.2%</span><span>vs. last Saturday</span></div><div className="stat-mini"><div className="mini-bars">{[26, 40, 30, 48, 36, 58, 42, 65, 50, 72, 60, 84].map((height, i) => <i key={i} style={{ height: `${height}%` }} />)}</div></div></article>
              <article className="stat-card"><div className="stat-heading"><span>Total products</span><span className="stat-icon"><Package size={17} /></span></div><div className="stat-value">{products.length + (databaseConnected ? 0 : 36)}</div><div className="stat-foot"><span className="growth-tag growth-neutral"><ArrowUpRight size={13} />4 new</span><span>this month</span></div><div className="stat-note"><span className="note-dot" />Across {categories.length - 1} categories</div></article>
              <article className="stat-card"><div className="stat-heading"><span>Low stock items</span><span className="stat-icon"><Activity size={17} /></span></div><div className="stat-value">{lowStock + (databaseConnected ? products.filter((product) => product.stock === 0).length : 3)}<span className="stat-unit"> items</span></div><div className="stat-foot"><span className="stock-alert">Needs attention</span></div><button className="text-link stat-link" onClick={() => navigate("Products")}>Review inventory <ArrowUpRight size={14} /></button></article>
            </div>

            <div className="dashboard-charts">
              <section className="panel sales-chart-panel">
                <div className="panel-heading"><div><p className="eyebrow">YOUR PERFORMANCE</p><h2>Sales overview</h2></div><div className="panel-actions"><span className="chart-legend"><i />Sales</span><select className="select-small" value={chartPeriod} onChange={(event) => setChartPeriod(event.target.value)} aria-label="Sales chart period"><option>This week</option><option>This month</option><option>This year</option></select></div></div>
                <div className="chart-total"><strong>{money(todaySales + 2846)}</strong><span className="growth-tag"><ArrowUpRight size={13} />14.6%</span><small>compared to previous period</small></div>
                <div className="line-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={salesSeries} margin={{ top: 10, right: 12, left: -20, bottom: 0 }}><CartesianGrid vertical={false} stroke="#eeefeb" strokeDasharray="3 5" /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} dy={12} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} tickFormatter={(value: number) => `$${value}`} /><Tooltip formatter={(value) => [money(Number(value)), "Sales"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /><Line type="monotone" dataKey="sales" stroke="#D2FF4C" strokeWidth={3} dot={{ r: 3, fill: "#D2FF4C", stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5, fill: "#D2FF4C", stroke: "#181916", strokeWidth: 2 }} /></LineChart></ResponsiveContainer></div>
              </section>
              <section className="panel category-panel">
                <div className="panel-heading"><div><p className="eyebrow">AT A GLANCE</p><h2>Sales by category</h2></div><button className="icon-button tiny" aria-label="Category chart options"><Ellipsis size={18} /></button></div>
                <div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={categorySeries} dataKey="value" nameKey="name" innerRadius={66} outerRadius={86} paddingAngle={4} stroke="none" startAngle={90} endAngle={-270}>{categorySeries.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip formatter={(value) => [`${value}%`, "Sales mix"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /></PieChart></ResponsiveContainer><div className="donut-center"><strong>4</strong><span>categories</span></div></div>
                <div className="category-legend">{categorySeries.map((item) => <div key={item.name}><span><i style={{ background: item.color }} />{item.name}</span><strong>{item.value}%</strong></div>)}</div>
              </section>
            </div>

            <div className="dashboard-bottom">
              <section className="panel top-products-panel"><div className="panel-heading"><div><p className="eyebrow">FAN FAVORITES</p><h2>Top-selling products</h2></div><button className="text-link" onClick={() => navigate("Products")}>View all <ArrowUpRight size={14} /></button></div>
                <div className="top-product-list">{products.slice(0, 4).map((product, index) => <div className="top-product" key={product.id}><span className={`product-thumb thumb-${index % 4}`}>{product.emoji}</span><span className="top-product-name"><strong>{product.name}</strong><small>{product.category}</small></span><div className="product-sales"><strong>{[42, 36, 29, 24][index]} sold</strong><small>{money(product.price * [42, 36, 29, 24][index])}</small></div><span className="product-rank">0{index + 1}</span></div>)}</div>
              </section>
              <section className="panel recent-orders-panel"><div className="panel-heading"><div><p className="eyebrow">JUST CAME IN</p><h2>Recent orders</h2></div><button className="text-link" onClick={() => navigate("Orders")}>View all <ArrowUpRight size={14} /></button></div>
                <div className="recent-order-list">{orders.slice(0, 4).map((order) => <button className="recent-order" key={order.id} onClick={() => { setSelectedOrder(order); setDialog("order"); }}><span className="recent-order-icon"><ShoppingBag size={15} /></span><span className="recent-order-copy"><strong>{order.id}</strong><small>{order.date}</small></span><strong className="recent-order-total">{money(order.total)}</strong><ChevronRight size={15} className="recent-chevron" /></button>)}</div>
              </section>
            </div>
          </div>}

          {page === "Sales" && <div className="sales-page">
            <SectionTitle eyebrow="POINT OF SALE" title="Make a sale" action={<span className="register-status"><span />Register is ready</span>} />
            <div className="pos-layout"><section className="pos-catalog">
              <div className="pos-search-row"><label className="search-field"><Search size={17} /><input placeholder="Search products..." value={productSearch} onChange={(event) => setProductSearch(event.target.value)} /><kbd>⌘ K</kbd></label><button className="button button-outline"><SlidersHorizontal size={15} />Filter</button></div>
              <div className="category-tabs">{categories.map((item) => <button className={category === item ? "category-tab active" : "category-tab"} key={item} onClick={() => setCategory(item)}>{item}</button>)}</div>
              <div className="pos-product-grid">{visibleProducts.map((product, index) => <button className={`pos-product ${product.stock === 0 ? "pos-product-disabled" : ""}`} key={product.id} onClick={() => addToCart(product)} disabled={product.stock === 0}><span className={`pos-product-image thumb-${index % 4}`}>{product.emoji}<span className="add-product-icon"><Plus size={15} /></span></span><span className="pos-product-info"><strong>{product.name}</strong><small>{product.category} <span>·</span> {product.stock} in stock</small><b>{money(product.price)}</b></span></button>)}</div>
              {visibleProducts.length === 0 && <div className="empty-state"><Search size={24} /><strong>No products match</strong><span>Try a different name or category.</span></div>}
            </section>
            <aside className="cart-panel"><div className="cart-heading"><div><p className="eyebrow">CURRENT SALE</p><h2>Order details</h2></div><span className="cart-count">{cart.reduce((sum, item) => sum + item.quantity, 0)} items</span></div><div className="customer-select"><span className="customer-avatar"><Users size={15} /></span><span><strong>Walk-in customer</strong><small>Guest checkout</small></span><ChevronDown size={15} /></div>
              <div className="cart-items">{cart.map(({ product, quantity }) => <div className="cart-item" key={product.id}><span className="cart-item-image">{product.emoji}</span><div className="cart-item-copy"><strong>{product.name}</strong><small>{money(product.price)} each</small><div className="quantity-control"><button aria-label={`Decrease ${product.name}`} onClick={() => updateQuantity(product.id, -1)}><Minus size={12} /></button><span>{quantity}</span><button aria-label={`Increase ${product.name}`} onClick={() => updateQuantity(product.id, 1)}><Plus size={12} /></button></div></div><div className="cart-item-total"><strong>{money(product.price * quantity)}</strong><button className="remove-item" onClick={() => setCart((current) => current.filter((line) => line.product.id !== product.id))}>Remove</button></div></div>)}
                {cart.length === 0 && <div className="cart-empty"><span><ShoppingCart size={21} /></span><strong>Your cart is waiting</strong><p>Add a product to get started with this sale.</p></div>}
              </div>
              <button className="discount-button" onClick={() => setDiscount(discount > 0 ? 0 : Number((cartSubtotal * 0.1).toFixed(2)))}><Tag size={15} />{discount > 0 ? "Remove 10% discount" : "Add a 10% discount"}<Plus size={14} /></button>
              <div className="cart-summary"><div><span>Subtotal</span><strong>{money(cartSubtotal)}</strong></div><div><span>Discount</span><strong>{discount ? `−${money(discount)}` : "—"}</strong></div><div><span>Tax <small>(8%)</small></span><strong>{money(tax)}</strong></div><div className="cart-grand-total"><span>Total due</span><strong>{money(cartTotal)}</strong></div></div>
              <button className="button button-accent checkout-button" disabled={cart.length === 0 || processingSale} onClick={() => setDialog("checkout")}>Continue to payment <ChevronRight size={17} /></button><p className="secure-note"><Check size={13} /> Secure checkout · Inventory updates automatically</p>
            </aside></div>
          </div>}

          {page === "Products" && <div className="products-page">
            <SectionTitle eyebrow="INVENTORY" title="Your products" action={<button className="button button-accent" onClick={() => startProductEdit(null)}><Plus size={16} />Add product</button>} />
            <div className="products-summary-row"><div className="inventory-summary"><span className="inventory-icon"><Package size={18} /></span><span><strong>{products.length} products</strong><small>Across {categories.length - 1} categories</small></span></div><div className="inventory-summary"><span className="inventory-icon inventory-alert"><Activity size={18} /></span><span><strong>{lowStock + products.filter((product) => product.stock === 0).length} need attention</strong><small>Low or out of stock</small></span></div><div className="products-toolbar"><label className="search-field"><Search size={16} /><input placeholder="Search products..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label><select className="select-small" aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select><select className="select-small" aria-label="Sort products" onChange={(event) => setProducts((current) => [...current].sort((a, b) => event.target.value === "price" ? a.price - b.price : a.name.localeCompare(b.name)))}><option value="name">Name A–Z</option><option value="price">Price: low to high</option></select></div></div>
            <section className="panel products-table-panel"><div className="panel-heading"><div><p className="eyebrow">PRODUCT CATALOG</p><h2>All products <span className="heading-count">{products.length}</span></h2></div><button className="icon-button tiny" aria-label="More product actions"><Ellipsis size={18} /></button></div>
              <div className="table-scroll"><table className="data-table product-table"><thead><tr><th>PRODUCT</th><th>CATEGORY</th><th>PRICE</th><th>IN STOCK</th><th>STATUS</th><th></th></tr></thead><tbody>
                {products.filter((product) => (category === "All items" || product.category === category) && product.name.toLowerCase().includes(tableSearch.toLowerCase())).map((product, index) => <tr key={product.id}><td><span className="product-cell"><span className={`product-thumb thumb-${index % 4}`}>{product.emoji}</span><span><strong>{product.name}</strong><small>SKU-{String(product.id).padStart(4, "0")}</small></span></span></td><td><span className="category-label">{product.category}</span></td><td className="amount-cell">{money(product.price)}</td><td><span className={product.stock <= 8 ? "stock-low" : ""}>{product.stock} units</span></td><td><span className={`status-pill ${product.stock === 0 ? "status-muted" : product.stock <= 8 ? "status-low" : ""}`}><span />{product.stock === 0 ? "Out of stock" : product.stock <= 8 ? "Low stock" : "In stock"}</span></td><td><div className="row-actions"><button className="icon-button tiny" aria-label={`Edit ${product.name}`} onClick={() => startProductEdit(product)}><Settings size={15} /></button><button className="icon-button tiny delete-button" aria-label={`Delete ${product.name}`} onClick={() => { setEditingProduct(product); setDialog("delete-product"); }}><X size={16} /></button></div></td></tr>)}
              </tbody></table></div>{products.length === 0 && <div className="empty-state"><Package size={24} /><strong>Your catalog is empty</strong><span>Add a product to start selling.</span></div>}
            </section>
          </div>}

          {page === "Orders" && <div className="orders-page">
            <SectionTitle eyebrow="TRANSACTIONS" title="Orders" action={<button className="button button-outline" onClick={exportCsv}><Download size={15} />Export</button>} />
            <div className="order-summary-cards"><div className="order-summary-card"><span className="summary-small-icon"><ShoppingBag size={16} /></span><span><small>Total orders</small><strong>{databaseConnected ? totalOrderCount : orders.length + 128}</strong></span><span className="growth-tag"><ArrowUpRight size={12} />12%</span></div><div className="order-summary-card"><span className="summary-small-icon"><Wallet size={16} /></span><span><small>Gross revenue</small><strong>{money(databaseConnected ? recentOrderRevenue : todaySales + 12840)}</strong></span><span className="growth-tag"><ArrowUpRight size={12} />8.4%</span></div><div className="order-summary-card"><span className="summary-small-icon"><Clock3 size={16} /></span><span><small>Average order</small><strong>{money(databaseConnected ? recentOrderRevenue / Math.max(1, completedOrders.length) : (todaySales + 12840) / (orders.length + 128))}</strong></span><span className="summary-caption">This month</span></div></div>
            <section className="panel orders-table-panel"><div className="panel-heading orders-tools"><div><p className="eyebrow">ALL TRANSACTIONS</p><h2>Order history</h2></div><div className="table-toolbar"><label className="search-field"><Search size={15} /><input placeholder="Search order..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label><button className="button button-outline"><CalendarDays size={15} />All dates<ChevronDown size={14} /></button></div></div>{renderOrdersTable(filteredOrders)}</section>
          </div>}

          {page === "Reports" && <div className="reports-page">
            <SectionTitle eyebrow="INSIGHTS & ANALYTICS" title="Reports" action={<button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Export PDF</button>} />
            <div className="report-filter-bar"><span><CalendarDays size={16} />Report period</span><div className="report-periods">{["Today", "7 days", "30 days", "Custom"].map((item) => <button key={item} className={reportPeriod === item ? "report-period active" : "report-period"} onClick={() => { setReportPeriod(item); if (databaseConnected) void loadReportData(item, reportFrom, reportTo); }}>{item}</button>)}</div>{reportPeriod === "Custom" && <div className="custom-date-range"><label>From<input type="date" value={reportFrom} onChange={(event) => { const value = event.target.value; setReportFrom(value); if (databaseConnected) void loadReportData("Custom", value, reportTo); }} /></label><label>To<input type="date" value={reportTo} onChange={(event) => { const value = event.target.value; setReportTo(value); if (databaseConnected) void loadReportData("Custom", reportFrom, value); }} /></label></div>}<button className="button button-accent report-export" onClick={exportReportCsv}><Download size={15} />Export CSV</button></div>
            {reportError && <p className="report-error" role="alert">{reportError}</p>}
            {reportLoading && <div className="loading-banner"><span />Updating report data…</div>}
            <div className="report-stats"><div className="report-stat"><span>Total revenue</span><strong>{money(reportRevenue)}</strong><small><ArrowUpRight size={13} /> {reportData ? "Completed sales in selected period" : "14.6% vs. previous period"}</small></div><div className="report-stat"><span>Orders completed</span><strong>{reportOrderCount}</strong><small><ArrowUpRight size={13} /> {reportData ? "Completed sales in selected period" : "8.2% vs. previous period"}</small></div><div className="report-stat"><span>Avg. order value</span><strong>{money(reportOrderCount ? reportRevenue / reportOrderCount : 0)}</strong><small><ArrowUpRight size={13} /> {reportData ? "Revenue per completed order" : "3.1% vs. previous period"}</small></div><div className="report-stat"><span>Estimated profit</span><strong>{money(reportProfit)}</strong><small>{reportData ? "Uses stored unit costs where available" : "38% average margin"}</small></div></div>
            <div className="reports-charts"><section className="panel report-chart-panel"><div className="panel-heading"><div><p className="eyebrow">REVENUE TRENDS</p><h2>Sales over time</h2></div><span className="growth-tag">{reportPeriod}</span></div><div className="report-line-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={reportData ? reportSalesSeries : salesSeries} margin={{ top: 10, right: 15, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="#eeefeb" strokeDasharray="3 5" /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} dy={12} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} tickFormatter={(value: number) => `$${value}`} /><Tooltip formatter={(value) => [money(Number(value)), "Sales"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /><Line type="monotone" dataKey="sales" stroke="#D2FF4C" strokeWidth={3} dot={false} /></LineChart></ResponsiveContainer></div></section>
              <section className="panel report-chart-panel"><div className="panel-heading"><div><p className="eyebrow">BEST PERFORMERS</p><h2>Products by revenue</h2></div><button className="icon-button tiny" aria-label="Product chart options"><Ellipsis size={18} /></button></div><div className="bar-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={reportProductRows.slice(0, 5).map((product) => ({ name: product.name.split(" ").slice(0, 2).join(" "), sales: product.revenue }))} layout="vertical" margin={{ top: 0, right: 12, left: 3, bottom: 0 }}><CartesianGrid horizontal={false} stroke="#eeefeb" /><XAxis type="number" hide /><YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#777970", fontSize: 11 }} width={74} /><Tooltip formatter={(value) => [money(Number(value)), "Revenue"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /><Bar dataKey="sales" fill="#D2FF4C" radius={[0, 5, 5, 0]} barSize={13} /></BarChart></ResponsiveContainer></div></section></div>
            <section className="panel product-report-panel"><div className="panel-heading"><div><p className="eyebrow">PERFORMANCE BREAKDOWN</p><h2>Product-wise report</h2></div><button className="text-link" onClick={exportReportCsv}>Download CSV <Download size={14} /></button></div><div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>CATEGORY</th><th>UNITS SOLD</th><th>REVENUE</th><th>EST. PROFIT</th></tr></thead><tbody>{reportProductRows.map((product, index) => { const catalogItem = products.find((item) => item.name === product.name); return <tr key={product.name}><td><span className="product-cell"><span className={`product-thumb thumb-${index % 4}`}>{catalogItem?.emoji ?? "📦"}</span><span><strong>{product.name}</strong><small>{catalogItem?.sku ?? "Sample data"}</small></span></span></td><td>{product.category}</td><td>{product.unitsSold}</td><td className="amount-cell">{money(product.revenue)}</td><td>{money(product.estimatedProfit)}</td></tr>; })}</tbody></table></div></section>
            <section className="panel category-report-panel"><div className="panel-heading"><div><p className="eyebrow">CATEGORY BREAKDOWN</p><h2>Category-wise report</h2></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>CATEGORY</th><th>UNITS SOLD</th><th>REVENUE</th></tr></thead><tbody>{reportCategoryRows.map((categoryRow) => <tr key={categoryRow.category}><td>{categoryRow.category}</td><td>{categoryRow.unitsSold}</td><td className="amount-cell">{money(categoryRow.revenue)}</td></tr>)}</tbody></table></div></section>
          </div>}

          {page === "Settings" && <div className="settings-page"><SectionTitle eyebrow="YOUR WORKSPACE" title="Settings" /><div className="settings-layout"><nav className="settings-menu"><button className="settings-menu-item selected"><Settings size={17} />General</button><button className="settings-menu-item"><Users size={17} />Team & access</button><button className="settings-menu-item"><CreditCard size={17} />Payments</button><button className="settings-menu-item"><Bell size={17} />Notifications</button></nav><section className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">STORE PROFILE</p><h2>General information</h2></div><button className="button button-outline" onClick={() => addNotice("Your settings are up to date.")}>Save changes</button></div>
            <div className="database-connection"><div><strong>MySQL database</strong><small>{databaseConnected ? "Connected · products and sales save to your database" : "Connect to switch from sample data to your database"}</small></div>{databaseConnected ? <button className="button button-outline" onClick={disconnectDatabase}><LogOut size={14} />Disconnect</button> : <form onSubmit={connectToDatabase}><input type="email" required value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} aria-label="Database account email" placeholder="Email" /><input type="password" required value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} aria-label="Database account password" placeholder="Password" /><button className="button button-accent" disabled={connecting}>{connecting ? "Connecting…" : "Connect database"}</button></form>}{connectionError && <p className="connection-error" role="alert">{connectionError}</p>}</div>
            <div className="store-profile"><span className="store-profile-mark">N</span><div><strong>Northstar Goods</strong><small>Store logo · 400 × 400 px</small></div><button className="button button-outline">Change logo</button></div><label className="settings-label">Store name<input defaultValue="Northstar Goods" /></label><label className="settings-label">Store email<input defaultValue="hello@northstargoods.com" /></label><div className="settings-two-col"><label className="settings-label">Currency<select defaultValue="USD — US Dollar"><option>USD — US Dollar</option></select></label><label className="settings-label">Timezone<select defaultValue="Pacific Time (PT)"><option>Pacific Time (PT)</option></select></label></div><div className="settings-divider" /><div className="settings-heading"><span><strong>Low stock alerts</strong><small>Get notified when a product is running low.</small></span><button className="toggle-switch enabled" aria-label="Toggle low stock alerts"><i /></button></div><div className="settings-heading"><span><strong>Daily sales summary</strong><small>Receive a summary of your store’s performance.</small></span><button className="toggle-switch enabled" aria-label="Toggle daily sales summary"><i /></button></div></section></div></div>}

        </div>
        <footer className="app-footer"><span>© 2026 Northstar Goods</span><span>Made for the little things that make a big difference <span className="footer-spark">✳</span></span><span>v1.0.0 <span className="footer-status"><i />All systems normal</span></span></footer>
      </div>
      <nav className="mobile-nav">{renderNavigation(true)}</nav>
      {notice && <div className="toast"><span className="toast-check"><Check size={14} /></span>{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}

      {dialog === "product" && <Modal title={editingProduct ? "Edit product" : "Add a product"} onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveProduct}><label>Product name<input autoFocus value={draftName} onChange={(event) => setDraftName(event.target.value)} placeholder="e.g. Handmade ceramic bowl" /></label><label>Category<select value={draftCategory} onChange={(event) => setDraftCategory(event.target.value)}>{Array.from(new Set([...categories.filter((item) => item !== "All items"), "Home", "Accessories", "Wellness", "Stationery"])).map((item) => <option key={item}>{item}</option>)}</select></label><div className="form-grid"><label>Price (USD)<input type="number" min="0.01" step="0.01" value={draftPrice} onChange={(event) => setDraftPrice(event.target.value)} placeholder="0.00" /></label><label>Stock quantity<input type="number" min="0" step="1" value={draftStock} onChange={(event) => setDraftStock(event.target.value)} placeholder="0" /></label></div>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingProduct ? "Save changes" : "Add product"}</button></div></form>
      </Modal>}
      {dialog === "checkout" && <Modal title="Complete your sale" onClose={() => setDialog(null)}><div className="checkout-modal-total"><span>Total due</span><strong>{money(cartTotal)}</strong></div><p className="modal-label">Choose a payment method</p><div className="payment-options"><button className={payment === "Card" ? "payment-option selected" : "payment-option"} onClick={() => setPayment("Card")}><CreditCard size={20} /><strong>Card</strong><small>Credit or debit</small>{payment === "Card" && <Check size={15} className="payment-check" />}</button><button className={payment === "Cash" ? "payment-option selected" : "payment-option"} onClick={() => setPayment("Cash")}><Banknote size={20} /><strong>Cash</strong><small>In-person payment</small>{payment === "Cash" && <Check size={15} className="payment-check" />}</button></div><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Back to order</button><button className="button button-accent" disabled={processingSale} onClick={completeCheckout}>{processingSale ? "Processing…" : `Charge ${money(cartTotal)}`} <ChevronRight size={16} /></button></div></Modal>}
      {dialog === "receipt" && selectedOrder && <Modal title="Sale complete" onClose={() => setDialog(null)}><div className="receipt-success"><span><Check size={22} /></span><strong>Payment received</strong><small>{selectedOrder.id} · {selectedOrder.date}</small></div><div className="receipt-items">{selectedOrder.items.map((item) => <div key={item.name}><span>{item.quantity} × {item.name}</span><strong>{money(item.quantity * item.price)}</strong></div>)}<div><span>Payment · {selectedOrder.payment}</span><strong>{money(selectedOrder.total)}</strong></div></div><div className="modal-actions"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Print receipt</button><button className="button button-accent" onClick={() => setDialog(null)}>Done <Check size={15} /></button></div></Modal>}
      {dialog === "order" && selectedOrder && <Modal title={`Order ${selectedOrder.id}`} onClose={() => setDialog(null)}><div className="order-detail-meta"><span><CalendarDays size={14} />{selectedOrder.date}</span><span><CreditCard size={14} />{selectedOrder.payment}</span><span className={`status-pill ${selectedOrder.status === "Refunded" ? "status-muted" : ""}`}><span />{selectedOrder.status}</span></div><div className="receipt-items">{selectedOrder.items.map((item) => <div key={item.name}><span>{item.quantity} × {item.name}</span><strong>{money(item.quantity * item.price)}</strong></div>)}<div className="receipt-total"><span>Order total</span><strong>{money(selectedOrder.total)}</strong></div></div><div className="modal-actions"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Print</button><button className="button button-danger" onClick={() => setDialog("delete-order")}>Delete order</button>{selectedOrder.status === "Completed" && <button className="button button-danger" onClick={() => setDialog("refund")}>Refund order</button>}</div></Modal>}
      {dialog === "refund" && selectedOrder && <Modal title="Refund this order?" onClose={() => setDialog("order")}><p className="confirm-copy">This will mark <strong>{selectedOrder.id}</strong> as refunded and return the sold items to your inventory. This action can’t be undone.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog("order")}>Keep order</button><button className="button button-danger" onClick={() => refundOrder(selectedOrder)}>Confirm refund</button></div></Modal>}
      {dialog === "delete-product" && editingProduct && <Modal title="Delete this product?" onClose={() => setDialog(null)}><p className="confirm-copy">Remove <strong>{editingProduct.name}</strong> from your catalog? This product won’t be available for new sales.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep product</button><button className="button button-danger" onClick={() => deleteProduct(editingProduct)}>Delete product</button></div></Modal>}
      {dialog === "delete-order" && selectedOrder && <Modal title="Delete this order?" onClose={() => setDialog("order")}><p className="confirm-copy">Permanently remove <strong>{selectedOrder.id}</strong>?{selectedOrder.status === "Completed" ? " Its sold items will be returned to inventory." : " This order has already been refunded."}</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog("order")}>Keep order</button><button className="button button-danger" onClick={() => deleteOrder(selectedOrder)}>Delete order</button></div></Modal>}
    </main>
  );
}
