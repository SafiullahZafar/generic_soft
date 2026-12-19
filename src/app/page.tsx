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
  Tag,
  Upload,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Image from "next/image";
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
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type Product = {
  id: number;
  sku?: string;
  name: string;
  category: string;
  price: number;
  costPrice: number;
  stock: number;
  reorderLevel: number;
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
  costPrice: string | number | null;
  stock: number;
  reorderLevel: number;
  image: string | null;
  category: { name: string };
};

type ApiSupplier = { id: number; name: string; phone: string | null; email: string | null; address: string | null; balanceOwed: string | number };
type ApiPurchase = {
  id: string;
  invoiceNumber: string;
  supplierId: number;
  supplier: { name: string };
  date: string;
  status: Purchase["status"];
  paymentStatus: Purchase["paymentStatus"];
  total: string | number;
  amountPaid: string | number;
  items: { id: number; productId: number; productName?: string; product: { name: string }; quantity: number; returnedQuantity: number; costPrice: string | number }[];
};
type ApiExpense = {
  id: string;
  date: string;
  categoryId: number;
  category: { name: string };
  amount: string | number;
  paymentMethod: string;
  description: string;
  receiptUrl: string | null;
  recurringExpenseId: string | null;
};
type ApiMovement = {
  id: string;
  productId: number;
  product: { name: string };
  type: string;
  quantity: number;
  reason: string;
  note: string | null;
  user: { name: string } | null;
  createdAt: string;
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
  summary: {
    orders: number;
    grossRevenue: number;
    estimatedProfit: number;
    purchases: number;
    expenseTotal: number;
    costOfGoods: number;
    netProfit: number;
    stockValue: number;
  };
  products: { name: string; category: string; unitsSold: number; revenue: number; estimatedProfit: number }[];
  categories: { category: string; unitsSold: number; revenue: number }[];
  salesByDay: Record<string, number>;
  purchases: { invoiceNumber: string; supplier: string; date: string; status: string; total: number; paymentStatus: string }[];
  supplierBalances: { id: number; name: string; balanceOwed: number }[];
  expenses: { id: string; date: string; category: string; amount: number; description: string }[];
  expensesByCategory: { category: string; amount: number }[];
  stockValuation: { id: number; name: string; sku: string; category: string; quantity: number; unitCost: number; value: number }[];
};

type Supplier = { id: number; name: string; phone: string; email: string; address: string; balanceOwed: number };
type PurchaseLine = { id: number; productId: number; productName: string; quantity: number; costPrice: number; returnedQuantity: number };
type Purchase = {
  id: string;
  invoiceNumber: string;
  supplierId: number;
  supplierName: string;
  date: string;
  status: "PENDING" | "RECEIVED" | "CANCELLED";
  paymentStatus: "PAID" | "PARTIAL" | "UNPAID";
  total: number;
  amountPaid: number;
  items: PurchaseLine[];
};
type StockMovement = { id: string; productId: number; productName: string; type: string; quantity: number; reason: string; note: string; user: string; createdAt: string };
type ExpenseCategory = { id: number; name: string; isSystem: boolean };
type Expense = { id: string; date: string; categoryId: number; categoryName: string; amount: number; paymentMethod: string; description: string; receiptUrl: string | null; recurring: boolean };
type StoreSettings = { businessName: string; address: string; phone: string; currency: string; taxRate: number; logoUrl: string | null };
type AppRole = "ADMIN" | "MANAGER" | "CASHIER";
type Page = "Dashboard" | "Sales" | "Products" | "Orders" | "Inventory" | "Purchases" | "Suppliers" | "Expenses" | "Reports" | "Settings";

const initialProducts: Product[] = [
  { id: 1, sku: "NS-HOME-001", name: "Ceramic pour-over set", category: "Home", price: 42, costPrice: 18, stock: 18, reorderLevel: 5, emoji: "☕" },
  { id: 2, sku: "NS-ACC-001", name: "Everyday tote bag", category: "Accessories", price: 28, costPrice: 10, stock: 7, reorderLevel: 8, emoji: "👜" },
  { id: 3, sku: "NS-HOME-002", name: "Linen table runner", category: "Home", price: 36, costPrice: 14, stock: 24, reorderLevel: 6, emoji: "🪡" },
  { id: 4, sku: "NS-WELL-001", name: "Botanical candle", category: "Wellness", price: 22, costPrice: 8, stock: 4, reorderLevel: 8, emoji: "🕯️" },
  { id: 5, sku: "NS-HOME-003", name: "Stoneware mug", category: "Home", price: 18, costPrice: 6, stock: 31, reorderLevel: 10, emoji: "🍵" },
  { id: 6, sku: "NS-STAT-001", name: "Daily journal", category: "Stationery", price: 16, costPrice: 5, stock: 12, reorderLevel: 6, emoji: "📔" },
  { id: 7, sku: "NS-ACC-002", name: "Woven market basket", category: "Accessories", price: 54, costPrice: 22, stock: 9, reorderLevel: 4, emoji: "🧺" },
  { id: 8, sku: "NS-WELL-002", name: "Essential oil blend", category: "Wellness", price: 24, costPrice: 9, stock: 0, reorderLevel: 5, emoji: "🌿" },
];

const seededOrders: Order[] = [
  { id: "ORD-2048", date: "Today, 10:42 AM", items: [{ name: "Ceramic pour-over set", quantity: 1, price: 42 }, { name: "Stoneware mug", quantity: 2, price: 18 }], total: 78.62, payment: "Card", status: "Completed" },
  { id: "ORD-2047", date: "Today, 10:18 AM", items: [{ name: "Everyday tote bag", quantity: 1, price: 28 }], total: 30.24, payment: "Cash", status: "Completed" },
  { id: "ORD-2046", date: "Today, 9:56 AM", items: [{ name: "Linen table runner", quantity: 1, price: 36 }, { name: "Botanical candle", quantity: 1, price: 22 }], total: 62.64, payment: "Card", status: "Completed" },
  { id: "ORD-2045", date: "Today, 9:24 AM", items: [{ name: "Daily journal", quantity: 2, price: 16 }], total: 34.56, payment: "Cash", status: "Completed" },
  { id: "ORD-2044", date: "Today, 8:51 AM", items: [{ name: "Woven market basket", quantity: 1, price: 54 }], total: 58.32, payment: "Card", status: "Completed" },
];
const initialSuppliers: Supplier[] = [
  { id: 1, name: "Meadow & Stone Supply", phone: "+1 415 555 0134", email: "hello@meadowstone.example", address: "San Francisco, CA", balanceOwed: 102 },
  { id: 2, name: "Common Thread Wholesale", phone: "+1 415 555 0181", email: "orders@commonthread.example", address: "Oakland, CA", balanceOwed: 512 },
  { id: 3, name: "Juniper Paper Co.", phone: "+1 415 555 0162", email: "trade@juniperpaper.example", address: "Berkeley, CA", balanceOwed: 186 },
];
const initialCategories: ExpenseCategory[] = [
  { id: 1, name: "Rent", isSystem: true }, { id: 2, name: "Salaries", isSystem: true },
  { id: 3, name: "Electricity", isSystem: true }, { id: 4, name: "Internet", isSystem: true },
  { id: 5, name: "Transport", isSystem: true }, { id: 6, name: "Maintenance", isSystem: true },
  { id: 7, name: "Other", isSystem: true },
];
const initialExpenses: Expense[] = [
  { id: "EXP-1001", date: "2026-12-01", categoryId: 1, categoryName: "Rent", amount: 3200, paymentMethod: "BANK_TRANSFER", description: "Monthly store rent", receiptUrl: null, recurring: true },
  { id: "EXP-1002", date: "2026-12-15", categoryId: 2, categoryName: "Salaries", amount: 5400, paymentMethod: "BANK_TRANSFER", description: "Monthly team payroll", receiptUrl: null, recurring: true },
  { id: "EXP-1003", date: "2026-12-08", categoryId: 3, categoryName: "Electricity", amount: 186.45, paymentMethod: "BANK_TRANSFER", description: "December electricity bill", receiptUrl: null, recurring: false },
  { id: "EXP-1004", date: "2026-12-04", categoryId: 4, categoryName: "Internet", amount: 79.99, paymentMethod: "CARD", description: "Business internet", receiptUrl: null, recurring: false },
  { id: "EXP-1005", date: "2026-12-11", categoryId: 5, categoryName: "Transport", amount: 42, paymentMethod: "CASH", description: "Local delivery and pickup", receiptUrl: null, recurring: false },
];
const initialPurchases: Purchase[] = [
  { id: "PUR-1001", invoiceNumber: "INV-DEMO-1001", supplierId: 1, supplierName: "Meadow & Stone Supply", date: "2026-12-07", status: "RECEIVED", paymentStatus: "PARTIAL", total: 202, amountPaid: 100, items: [{ id: 1, productId: 1, productName: "Ceramic pour-over set", quantity: 8, costPrice: 17, returnedQuantity: 0 }, { id: 2, productId: 5, productName: "Stoneware mug", quantity: 12, costPrice: 5.5, returnedQuantity: 0 }] },
  { id: "PUR-1002", invoiceNumber: "INV-DEMO-1002", supplierId: 2, supplierName: "Common Thread Wholesale", date: "2026-12-12", status: "RECEIVED", paymentStatus: "UNPAID", total: 212, amountPaid: 0, items: [{ id: 3, productId: 2, productName: "Everyday tote bag", quantity: 10, costPrice: 9.5, returnedQuantity: 0 }, { id: 4, productId: 7, productName: "Woven market basket", quantity: 4, costPrice: 20, returnedQuantity: 0 }] },
  { id: "PUR-1003", invoiceNumber: "INV-DEMO-1003", supplierId: 3, supplierName: "Juniper Paper Co.", date: "2026-12-18", status: "PENDING", paymentStatus: "UNPAID", total: 186, amountPaid: 0, items: [{ id: 5, productId: 6, productName: "Daily journal", quantity: 20, costPrice: 4.5, returnedQuantity: 0 }, { id: 6, productId: 8, productName: "Essential oil blend", quantity: 12, costPrice: 8, returnedQuantity: 0 }] },
];
const initialMovements: StockMovement[] = [
  { id: "MOV-1001", productId: 1, productName: "Ceramic pour-over set", type: "PURCHASE_RECEIVED", quantity: 8, reason: "Purchase received", note: "Invoice INV-DEMO-1001", user: "Morgan Lee", createdAt: "2026-12-07T10:00:00.000Z" },
  { id: "MOV-1002", productId: 5, productName: "Stoneware mug", type: "SALE", quantity: -2, reason: "Sale", note: "Order ORD-2048", user: "Jamie Davis", createdAt: "2026-12-19T10:42:00.000Z" },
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
const fromApiProduct = (product: ApiProduct): Product => ({
  id: product.id,
  sku: product.sku,
  name: product.name,
  category: product.category.name,
  price: Number(product.price),
  costPrice: Number(product.costPrice ?? 0),
  stock: product.stock,
  reorderLevel: product.reorderLevel,
  emoji: product.image ?? "📦",
});
const fromApiSupplier = (supplier: ApiSupplier): Supplier => ({
  id: supplier.id,
  name: supplier.name,
  phone: supplier.phone ?? "",
  email: supplier.email ?? "",
  address: supplier.address ?? "",
  balanceOwed: Number(supplier.balanceOwed),
});
const fromApiPurchase = (purchase: ApiPurchase): Purchase => ({
  id: purchase.id,
  invoiceNumber: purchase.invoiceNumber,
  supplierId: purchase.supplierId,
  supplierName: purchase.supplier.name,
  date: purchase.date.slice(0, 10),
  status: purchase.status,
  paymentStatus: purchase.paymentStatus,
  total: Number(purchase.total),
  amountPaid: Number(purchase.amountPaid),
  items: purchase.items.map((item) => ({
    id: item.id,
    productId: item.productId,
    productName: item.productName ?? item.product.name,
    quantity: item.quantity,
    costPrice: Number(item.costPrice),
    returnedQuantity: item.returnedQuantity,
  })),
});
const fromApiExpense = (expense: ApiExpense): Expense => ({
  id: expense.id,
  date: expense.date.slice(0, 10),
  categoryId: expense.categoryId,
  categoryName: expense.category.name,
  amount: Number(expense.amount),
  paymentMethod: expense.paymentMethod,
  description: expense.description,
  receiptUrl: expense.receiptUrl,
  recurring: Boolean(expense.recurringExpenseId),
});
const fromApiMovement = (movement: ApiMovement): StockMovement => ({
  id: movement.id,
  productId: movement.productId,
  productName: movement.product.name,
  type: movement.type,
  quantity: movement.quantity,
  reason: movement.reason,
  note: movement.note ?? "",
  user: movement.user?.name ?? "Former user",
  createdAt: movement.createdAt,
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
  const [inventoryMovements, setInventoryMovements] = useState(initialMovements);
  const [suppliers, setSuppliers] = useState(initialSuppliers);
  const [purchases, setPurchases] = useState(initialPurchases);
  const [expenses, setExpenses] = useState(initialExpenses);
  const [expenseCategories, setExpenseCategories] = useState(initialCategories);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>({
    businessName: "Northstar Goods",
    address: "18 Valencia Street, San Francisco, CA",
    phone: "+1 415 555 0140",
    currency: "USD",
    taxRate: 8,
    logoUrl: null,
  });
  const [databaseRole, setDatabaseRole] = useState<AppRole | null>(null);
  const [profileName, setProfileName] = useState("Jamie Davis");
  const [todayDateKey, setTodayDateKey] = useState("");
  const [greeting, setGreeting] = useState("Hello");
  const [todayLabel, setTodayLabel] = useState("TODAY");
  const [todayShortLabel, setTodayShortLabel] = useState("");
  const [totalOrderCount, setTotalOrderCount] = useState(137);
  const [cart, setCart] = useState<{ product: Product; quantity: number }[]>([]);
  const [category, setCategory] = useState("All items");
  const [productSearch, setProductSearch] = useState("");
  const [tableSearch, setTableSearch] = useState("");
  const [purchaseStatusFilter, setPurchaseStatusFilter] = useState("ALL");
  const [purchaseSupplierFilter, setPurchaseSupplierFilter] = useState("ALL");
  const [purchaseFrom, setPurchaseFrom] = useState("");
  const [purchaseTo, setPurchaseTo] = useState("");
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState("ALL");
  const [expenseFrom, setExpenseFrom] = useState("");
  const [expenseTo, setExpenseTo] = useState("");
  const [chartPeriod, setChartPeriod] = useState("This week");
  const [reportPeriod, setReportPeriod] = useState("7 days");
  const [reportKind, setReportKind] = useState("Sales");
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
  const [dialog, setDialog] = useState<"product" | "checkout" | "receipt" | "order" | "refund" | "delete-product" | "delete-order" | "adjustment" | "supplier" | "purchase" | "purchase-detail" | "purchase-return" | "expense" | "supplier-payment" | "expense-category" | "confirm-purchase-delete" | "confirm-purchase-cancel" | "confirm-supplier-delete" | "confirm-expense-delete" | "confirm-expense-category-delete" | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [notice, setNotice] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftCategory, setDraftCategory] = useState("Home");
  const [draftPrice, setDraftPrice] = useState("");
  const [draftStock, setDraftStock] = useState("");
  const [draftCostPrice, setDraftCostPrice] = useState("");
  const [draftReorderLevel, setDraftReorderLevel] = useState("5");
  const [draftProductId, setDraftProductId] = useState("");
  const [draftReason, setDraftReason] = useState("CORRECTION");
  const [draftDirection, setDraftDirection] = useState("ADD");
  const [draftQuantity, setDraftQuantity] = useState("1");
  const [draftNote, setDraftNote] = useState("");
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [draftSupplierName, setDraftSupplierName] = useState("");
  const [draftSupplierPhone, setDraftSupplierPhone] = useState("");
  const [draftSupplierEmail, setDraftSupplierEmail] = useState("");
  const [draftSupplierAddress, setDraftSupplierAddress] = useState("");
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [draftExpenseDate, setDraftExpenseDate] = useState("");
  const [draftExpenseCategory, setDraftExpenseCategory] = useState("1");
  const [draftExpenseAmount, setDraftExpenseAmount] = useState("");
  const [draftExpenseMethod, setDraftExpenseMethod] = useState("CASH");
  const [draftExpenseDescription, setDraftExpenseDescription] = useState("");
  const [draftExpenseReceipt, setDraftExpenseReceipt] = useState<string | null>(null);
  const [draftExpenseRecurring, setDraftExpenseRecurring] = useState(false);
  const [draftRecurringDay, setDraftRecurringDay] = useState("1");
  const [draftPurchaseSupplier, setDraftPurchaseSupplier] = useState("");
  const [draftPurchaseInvoice, setDraftPurchaseInvoice] = useState("");
  const [draftPurchaseDate, setDraftPurchaseDate] = useState("");
  const [draftPurchasePayment, setDraftPurchasePayment] = useState("0");
  const [draftPurchaseMethod, setDraftPurchaseMethod] = useState("CASH");
  const [purchaseLines, setPurchaseLines] = useState([{ productId: "", quantity: "1", costPrice: "" }]);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [purchaseReturnQuantities, setPurchaseReturnQuantities] = useState<Record<number, string>>({});
  const [expenseCategoryName, setExpenseCategoryName] = useState("");
  const [editingExpenseCategory, setEditingExpenseCategory] = useState<ExpenseCategory | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentPurchaseId, setPaymentPurchaseId] = useState("");
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(storeSettings);
  const [settingsLogo, setSettingsLogo] = useState<string | null>(null);
  const [formError, setFormError] = useState("");

  const money = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: storeSettings.currency }).format(amount);
  const categories = useMemo(() => ["All items", ...Array.from(new Set(products.map((product) => product.category)))], [products]);
  const cartSubtotal = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
  const tax = Math.max(0, cartSubtotal - discount) * (storeSettings.taxRate / 100);
  const cartTotal = Math.max(0, cartSubtotal - discount) + tax;
  const lowStock = products.filter((product) => product.stock > 0 && product.stock <= product.reorderLevel).length;
  const outOfStock = products.filter((product) => product.stock === 0).length;
  const totalExpenses = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  const totalPurchases = purchases.filter((purchase) => purchase.status !== "CANCELLED").reduce((sum, purchase) => sum + purchase.total, 0);
  const filteredPurchases = purchases.filter((purchase) =>
    (purchaseStatusFilter === "ALL" || purchase.status === purchaseStatusFilter) &&
    (purchaseSupplierFilter === "ALL" || purchase.supplierId === Number(purchaseSupplierFilter)) &&
    (!purchaseFrom || purchase.date >= purchaseFrom) &&
    (!purchaseTo || purchase.date <= purchaseTo) &&
    `${purchase.invoiceNumber} ${purchase.supplierName}`.toLowerCase().includes(tableSearch.toLowerCase()),
  );
  const filteredExpenses = expenses.filter((expense) =>
    (expenseCategoryFilter === "ALL" || expense.categoryId === Number(expenseCategoryFilter)) &&
    (!expenseFrom || expense.date >= expenseFrom) &&
    (!expenseTo || expense.date <= expenseTo) &&
    `${expense.description} ${expense.categoryName}`.toLowerCase().includes(tableSearch.toLowerCase()),
  );
  const filteredExpenseTotal = filteredExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const visibleProducts = products.filter((product) =>
    (category === "All items" || product.category === category) &&
    product.name.toLowerCase().includes(productSearch.toLowerCase()),
  );
  const filteredOrders = orders.filter((order) => `${order.id} ${order.payment} ${order.status}`.toLowerCase().includes(tableSearch.toLowerCase()));
  const completedOrders = orders.filter((order) => order.status === "Completed");
  const todayOrders = completedOrders.filter((order) => order.timestamp
    ? new Date(order.timestamp).toDateString() === todayDateKey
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
  const displayName = profileName.split(" ")[0] || profileName;
  const profileInitials = profileName.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase();
  const profileRoleLabel = databaseRole ? `${databaseRole[0]}${databaseRole.slice(1).toLowerCase()}` : "Store manager";
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = new Date();
      setTodayDateKey(now.toDateString());
      setGreeting(now.getHours() < 12 ? "Good morning" : now.getHours() < 17 ? "Good afternoon" : "Good evening");
      setTodayLabel(now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase());
      setTodayShortLabel(now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const addNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3200);
  };

  function navigate(nextPage: Page) {
    if (nextPage === "Settings" && databaseRole !== null && databaseRole !== "ADMIN") {
      addNotice("Only administrators can access Settings.");
      return;
    }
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
      const signedInUser = loginBody.user as { role: AppRole; name: string };
      const signedInRole = signedInUser.role;
      const [productResponse, orderResponse] = await Promise.all([fetch("/api/products"), fetch("/api/orders?limit=100")]);
      const productBody = await productResponse.json();
      const orderBody = await orderResponse.json();
      if (!productResponse.ok) throw new Error(productBody.error ?? "Unable to load products.");
      if (!orderResponse.ok) throw new Error(orderBody.error ?? "Unable to load orders.");
      setProducts((productBody.products as ApiProduct[]).map(fromApiProduct));
      setOrders((orderBody.orders as ApiOrder[]).map(fromApiOrder));
      setTotalOrderCount(orderBody.totalCount as number);
      setProfileName(signedInUser.name);
      setDatabaseRole(signedInRole);
      if (signedInRole !== "ADMIN" && page === "Settings") setPage("Dashboard");
      if (signedInRole !== "CASHIER") {
        const [inventoryResponse, supplierResponse, purchaseResponse, expenseResponse, categoryResponse] = await Promise.all([
          fetch("/api/inventory"), fetch("/api/suppliers"), fetch("/api/purchases"),
          fetch("/api/expenses"), fetch("/api/expense-categories"),
        ]);
        const [inventoryBody, supplierBody, purchaseBody, expenseBody, categoryBody] = await Promise.all([
          inventoryResponse.json(), supplierResponse.json(), purchaseResponse.json(), expenseResponse.json(), categoryResponse.json(),
        ]);
        const errorBody = [inventoryBody, supplierBody, purchaseBody, expenseBody, categoryBody].find((body) => body.error);
        if (errorBody) throw new Error(errorBody.error);
        setProducts((inventoryBody.products as ApiProduct[]).map(fromApiProduct));
        setInventoryMovements((inventoryBody.movements as ApiMovement[]).map(fromApiMovement));
        setSuppliers((supplierBody.suppliers as ApiSupplier[]).map(fromApiSupplier));
        setPurchases((purchaseBody.purchases as ApiPurchase[]).map(fromApiPurchase));
        setExpenses((expenseBody.expenses as ApiExpense[]).map(fromApiExpense));
        setExpenseCategories(categoryBody.categories as ExpenseCategory[]);
      }
      const settingsResponse = await fetch("/api/settings");
      const settingsBody = await settingsResponse.json();
      if (!settingsResponse.ok) throw new Error(settingsBody.error ?? "Unable to load store settings.");
      const savedSettings = {
        ...settingsBody.settings,
        taxRate: Number(settingsBody.settings.taxRate),
      } as StoreSettings;
      setStoreSettings(savedSettings);
      setSettingsDraft(savedSettings);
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
      setInventoryMovements(initialMovements);
      setSuppliers(initialSuppliers);
      setPurchases(initialPurchases);
      setExpenses(initialExpenses);
      setExpenseCategories(initialCategories);
      setDatabaseRole(null);
      setProfileName("Jamie Davis");
      setSettingsLogo(null);
      setSettingsDraft({
        businessName: "Northstar Goods",
        address: "18 Valencia Street, San Francisco, CA",
        phone: "+1 415 555 0140",
        currency: "USD",
        taxRate: 8,
        logoUrl: null,
      });
      setStoreSettings({
        businessName: "Northstar Goods",
        address: "18 Valencia Street, San Francisco, CA",
        phone: "+1 415 555 0140",
        currency: "USD",
        taxRate: 8,
        logoUrl: null,
      });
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
    setDraftCostPrice(product ? String(product.costPrice) : "");
    setDraftReorderLevel(product ? String(product.reorderLevel) : "5");
    setFormError("");
    setDialog("product");
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const price = Number(draftPrice);
    const stock = Number(draftStock);
    const costPrice = Number(draftCostPrice);
    const reorderLevel = Number(draftReorderLevel);
    if (!draftName.trim() || !Number.isFinite(price) || price <= 0 || !Number.isFinite(costPrice) || costPrice < 0 || !Number.isInteger(stock) || stock < 0 || !Number.isInteger(reorderLevel) || reorderLevel < 0) {
      setFormError("Enter a name, valid prices, and non-negative whole-number stock and reorder levels.");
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
            costPrice,
            stock,
            reorderLevel,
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
        ? { ...product, name: draftName.trim(), category: draftCategory, price, costPrice, stock: product.stock, reorderLevel }
        : product));
      addNotice("Product updated.");
    } else {
      setProducts((current) => [...current, { id: Math.max(0, ...current.map((product) => product.id)) + 1, name: draftName.trim(), category: draftCategory, price, costPrice, stock, reorderLevel, emoji: "📦" }]);
      addNotice("Product added.");
    }
    setDialog(null);
  }

  async function refreshInventoryData() {
    const response = await fetch("/api/inventory");
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "Unable to refresh inventory.");
    setProducts((body.products as ApiProduct[]).map(fromApiProduct));
    setInventoryMovements((body.movements as ApiMovement[]).map(fromApiMovement));
  }

  async function refreshPurchasingData() {
    const [purchaseResponse, supplierResponse] = await Promise.all([fetch("/api/purchases"), fetch("/api/suppliers")]);
    const [purchaseBody, supplierBody] = await Promise.all([purchaseResponse.json(), supplierResponse.json()]);
    if (!purchaseResponse.ok) throw new Error(purchaseBody.error ?? "Unable to refresh purchases.");
    if (!supplierResponse.ok) throw new Error(supplierBody.error ?? "Unable to refresh suppliers.");
    setPurchases((purchaseBody.purchases as ApiPurchase[]).map(fromApiPurchase));
    setSuppliers((supplierBody.suppliers as ApiSupplier[]).map(fromApiSupplier));
  }

  async function saveAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const productId = Number(draftProductId);
    const quantity = Number(draftQuantity);
    const product = products.find((item) => item.id === productId);
    if (!product || !Number.isInteger(quantity) || quantity <= 0) {
      setFormError("Choose a product and enter a positive whole-number quantity.");
      return;
    }
    if (draftDirection === "REMOVE" && quantity > product.stock) {
      setFormError("You cannot remove more units than are currently in stock.");
      return;
    }
    try {
      if (databaseConnected) {
        const response = await fetch("/api/inventory/adjustments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId, direction: draftDirection, quantity, reason: draftReason, note: draftNote }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to adjust stock.");
        await refreshInventoryData();
      } else {
        const delta = draftDirection === "ADD" ? quantity : -quantity;
        const movement: StockMovement = {
          id: `MOV-${Date.now()}`, productId, productName: product.name, type: "ADJUSTMENT",
          quantity: delta, reason: draftReason, note: draftNote, user: "Jamie Davis", createdAt: new Date().toISOString(),
        };
        setProducts((current) => current.map((item) => item.id === productId ? { ...item, stock: item.stock + delta } : item));
        setInventoryMovements((current) => [movement, ...current]);
      }
      setDialog(null);
      setFormError("");
      addNotice("Stock adjustment saved.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to adjust stock.");
    }
  }

  function startSupplierEdit(supplier: Supplier | null) {
    setEditingSupplier(supplier);
    setDraftSupplierName(supplier?.name ?? "");
    setDraftSupplierPhone(supplier?.phone ?? "");
    setDraftSupplierEmail(supplier?.email ?? "");
    setDraftSupplierAddress(supplier?.address ?? "");
    setFormError("");
    setDialog("supplier");
  }

  async function saveSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draftSupplierName.trim()) {
      setFormError("Supplier name is required.");
      return;
    }
    const input = { name: draftSupplierName.trim(), phone: draftSupplierPhone, email: draftSupplierEmail, address: draftSupplierAddress };
    try {
      if (databaseConnected) {
        const response = await fetch(editingSupplier ? `/api/suppliers/${editingSupplier.id}` : "/api/suppliers", {
          method: editingSupplier ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to save supplier.");
        await refreshPurchasingData();
      } else if (editingSupplier) {
        setSuppliers((current) => current.map((supplier) => supplier.id === editingSupplier.id ? { ...supplier, ...input } : supplier));
      } else {
        setSuppliers((current) => [...current, { ...input, id: Math.max(0, ...current.map((supplier) => supplier.id)) + 1, balanceOwed: 0 }]);
      }
      setDialog(null);
      addNotice(editingSupplier ? "Supplier updated." : "Supplier added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save supplier.");
    }
  }

  async function deleteSupplier(supplier: Supplier) {
    try {
      if (databaseConnected) {
        const response = await fetch(`/api/suppliers/${supplier.id}`, { method: "DELETE" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to delete supplier.");
        await refreshPurchasingData();
      } else {
        setSuppliers((current) => current.filter((item) => item.id !== supplier.id));
      }
      setDialog(null);
      addNotice("Supplier removed.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete supplier.");
    }
  }

  function startPurchaseEdit(purchase: Purchase | null) {
    setEditingPurchase(purchase);
    setDraftPurchaseSupplier(String(purchase?.supplierId ?? suppliers[0]?.id ?? ""));
    setDraftPurchaseInvoice(purchase?.invoiceNumber ?? `INV-${Date.now().toString().slice(-6)}`);
    setDraftPurchaseDate(purchase?.date ?? new Date().toISOString().slice(0, 10));
    setDraftPurchasePayment(String(purchase?.amountPaid ?? 0));
    setDraftPurchaseMethod("CASH");
    setPurchaseLines(purchase
      ? purchase.items.map((item) => ({ productId: String(item.productId), quantity: String(item.quantity), costPrice: String(item.costPrice) }))
      : [{ productId: "", quantity: "1", costPrice: "" }]);
    setFormError("");
    setDialog("purchase");
  }

  function updatePurchaseLine(index: number, patch: Partial<{ productId: string; quantity: string; costPrice: string }>) {
    setPurchaseLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  }

  async function savePurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const items = purchaseLines.map((line) => ({
      productId: Number(line.productId),
      quantity: Number(line.quantity),
      costPrice: Number(line.costPrice),
    }));
    if (!draftPurchaseSupplier || !draftPurchaseInvoice.trim() || items.some((item) => !Number.isInteger(item.productId) || item.productId <= 0 || !Number.isInteger(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.costPrice) || item.costPrice <= 0)) {
      setFormError("Add an invoice, supplier, and valid product quantities and costs.");
      return;
    }
    const amountPaid = Number(draftPurchasePayment);
    if (!Number.isFinite(amountPaid) || amountPaid < 0) {
      setFormError("Enter a valid initial payment.");
      return;
    }
    const payload = {
      invoiceNumber: draftPurchaseInvoice.trim(),
      supplierId: Number(draftPurchaseSupplier),
      date: new Date(`${draftPurchaseDate}T09:00:00`).toISOString(),
      items,
      amountPaid,
      ...(amountPaid > 0 ? { paymentMethod: draftPurchaseMethod } : {}),
    };
    try {
      if (databaseConnected) {
        const response = await fetch(editingPurchase ? `/api/purchases/${editingPurchase.id}` : "/api/purchases", {
          method: editingPurchase ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to save purchase.");
        await refreshPurchasingData();
      } else {
        const total = items.reduce((sum, item) => sum + item.quantity * item.costPrice, 0);
        if (amountPaid > total) throw new Error("Initial payment cannot exceed the purchase total.");
        const supplier = suppliers.find((item) => item.id === Number(draftPurchaseSupplier));
        if (!supplier) throw new Error("Choose a valid supplier.");
        const purchase: Purchase = {
          id: editingPurchase?.id ?? `PUR-${Date.now()}`,
          invoiceNumber: payload.invoiceNumber,
          supplierId: supplier.id,
          supplierName: supplier.name,
          date: draftPurchaseDate,
          status: "PENDING",
          paymentStatus: amountPaid >= total ? "PAID" : amountPaid > 0 ? "PARTIAL" : "UNPAID",
          total,
          amountPaid,
          items: items.map((item, index) => {
            const product = products.find((entry) => entry.id === item.productId);
            return { id: index + 1, productId: item.productId, productName: product?.name ?? "Unknown product", quantity: item.quantity, costPrice: item.costPrice, returnedQuantity: 0 };
          }),
        };
        if (editingPurchase) {
          setSuppliers((current) => current.map((item) => item.id === supplier.id ? { ...item, balanceOwed: item.balanceOwed + total - editingPurchase.total } : item));
          setPurchases((current) => current.map((item) => item.id === editingPurchase.id ? purchase : item));
        } else {
          setSuppliers((current) => current.map((item) => item.id === supplier.id ? { ...item, balanceOwed: item.balanceOwed + total - amountPaid } : item));
          setPurchases((current) => [purchase, ...current]);
        }
      }
      setDialog(null);
      addNotice(editingPurchase ? "Purchase updated." : "Purchase saved.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save purchase.");
    }
  }

  async function changePurchaseStatus(purchase: Purchase, action: "receive" | "cancel" | "delete") {
    if ((action === "cancel" || action === "delete") && purchase.amountPaid > 0) {
      addNotice("Record a supplier payment refund before cancelling or deleting this purchase.");
      return;
    }
    try {
      if (databaseConnected) {
        const method = action === "delete" ? "DELETE" : "POST";
        const path = action === "delete" ? `/api/purchases/${purchase.id}` : `/api/purchases/${purchase.id}/${action}`;
        const response = await fetch(path, { method });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? `Unable to ${action} purchase.`);
        if (action === "receive") await refreshInventoryData();
        await refreshPurchasingData();
      } else if (action === "receive") {
        setProducts((current) => current.map((product) => {
          const item = purchase.items.find((line) => line.productId === product.id);
          return item ? { ...product, stock: product.stock + item.quantity, costPrice: item.costPrice } : product;
        }));
        setPurchases((current) => current.map((item) => item.id === purchase.id ? { ...item, status: "RECEIVED" } : item));
        setInventoryMovements((current) => [
          ...purchase.items.map((item) => ({ id: `MOV-${Date.now()}-${item.id}`, productId: item.productId, productName: item.productName, type: "PURCHASE_RECEIVED", quantity: item.quantity, reason: "Purchase received", note: `Invoice ${purchase.invoiceNumber}`, user: "Jamie Davis", createdAt: new Date().toISOString() })),
          ...current,
        ]);
      } else if (action === "cancel") {
        setPurchases((current) => current.map((item) => item.id === purchase.id ? { ...item, status: "CANCELLED" } : item));
        setSuppliers((current) => current.map((item) => item.id === purchase.supplierId ? { ...item, balanceOwed: Math.max(0, item.balanceOwed - (purchase.total - purchase.amountPaid)) } : item));
      } else {
        setPurchases((current) => current.filter((item) => item.id !== purchase.id));
        setSuppliers((current) => current.map((item) => item.id === purchase.supplierId ? { ...item, balanceOwed: Math.max(0, item.balanceOwed - (purchase.total - purchase.amountPaid)) } : item));
      }
      setDialog(null);
      setSelectedPurchase(null);
      addNotice(`Purchase ${action === "receive" ? "received" : action === "cancel" ? "cancelled" : "deleted"}.`);
    } catch (error) {
      addNotice(error instanceof Error ? error.message : `Unable to ${action} purchase.`);
    }
  }

  async function returnPurchase(purchase: Purchase) {
    const items = purchase.items.map((item) => ({
      purchaseItemId: item.id,
      quantity: Number(purchaseReturnQuantities[item.id] ?? 0),
    })).filter((item) => item.quantity > 0);
    if (!items.length) {
      setFormError("Enter a return quantity for at least one product.");
      return;
    }
    try {
      if (databaseConnected) {
        const response = await fetch(`/api/purchases/${purchase.id}/return`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to return items.");
        await Promise.all([refreshInventoryData(), refreshPurchasingData()]);
      } else {
        for (const returned of items) {
          const line = purchase.items.find((item) => item.id === returned.purchaseItemId)!;
          if (returned.quantity > line.quantity - line.returnedQuantity) throw new Error(`Return amount exceeds received quantity for ${line.productName}.`);
          const product = products.find((item) => item.id === line.productId);
          if (!product || returned.quantity > product.stock) throw new Error(`Not enough stock to return ${line.productName}.`);
        }
        const value = items.reduce((sum, returned) => sum + purchase.items.find((item) => item.id === returned.purchaseItemId)!.costPrice * returned.quantity, 0);
        if (purchase.total - value < purchase.amountPaid) throw new Error("Return exceeds the unpaid supplier balance.");
        setProducts((current) => current.map((product) => {
          const returned = items.find((item) => purchase.items.find((line) => line.id === item.purchaseItemId)?.productId === product.id);
          return returned ? { ...product, stock: product.stock - returned.quantity } : product;
        }));
        setPurchases((current) => current.map((item) => item.id === purchase.id ? {
          ...item,
          total: item.total - value,
          items: item.items.map((line) => ({ ...line, returnedQuantity: line.returnedQuantity + (items.find((returned) => returned.purchaseItemId === line.id)?.quantity ?? 0) })),
        } : item));
        setSuppliers((current) => current.map((item) => item.id === purchase.supplierId ? { ...item, balanceOwed: Math.max(0, item.balanceOwed - value) } : item));
      }
      setDialog("purchase-detail");
      setFormError("");
      addNotice("Supplier return saved and stock reduced.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to return items.");
    }
  }

  function startExpenseEdit(expense: Expense | null) {
    setEditingExpense(expense);
    setDraftExpenseDate(expense?.date ?? new Date().toISOString().slice(0, 10));
    setDraftExpenseCategory(String(expense?.categoryId ?? expenseCategories[0]?.id ?? ""));
    setDraftExpenseAmount(expense ? String(expense.amount) : "");
    setDraftExpenseMethod(expense?.paymentMethod ?? "CASH");
    setDraftExpenseDescription(expense?.description ?? "");
    setDraftExpenseReceipt(expense?.receiptUrl ?? null);
    setDraftExpenseRecurring(expense?.recurring ?? false);
    setDraftRecurringDay("1");
    setFormError("");
    setDialog("expense");
  }

  async function saveExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(draftExpenseAmount);
    const categoryId = Number(draftExpenseCategory);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(categoryId) || !draftExpenseDescription.trim()) {
      setFormError("Choose a category, enter a valid amount, and add a description.");
      return;
    }
    if (draftExpenseRecurring && !editingExpense && !draftRecurringDay) {
      setFormError("Choose the day of the month for this recurring expense.");
      return;
    }
    const category = expenseCategories.find((item) => item.id === categoryId);
    if (!category) {
      setFormError("Choose a valid expense category.");
      return;
    }
    const input = {
      date: new Date(`${draftExpenseDate}T09:00:00`).toISOString(),
      categoryId,
      amount,
      paymentMethod: draftExpenseMethod,
      description: draftExpenseDescription.trim(),
      receiptUrl: draftExpenseReceipt,
      recurring: draftExpenseRecurring && !editingExpense,
      ...(draftExpenseRecurring && !editingExpense ? { dayOfMonth: Number(draftRecurringDay) } : {}),
    };
    try {
      if (databaseConnected) {
        const response = await fetch(editingExpense ? `/api/expenses/${editingExpense.id}` : "/api/expenses", {
          method: editingExpense ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to save expense.");
        const refreshed = await fetch("/api/expenses");
        const refreshedBody = await refreshed.json();
        if (!refreshed.ok) throw new Error(refreshedBody.error ?? "Expense saved but list refresh failed.");
        setExpenses((refreshedBody.expenses as ApiExpense[]).map(fromApiExpense));
      } else if (editingExpense) {
        setExpenses((current) => current.map((item) => item.id === editingExpense.id
          ? { ...item, date: draftExpenseDate, categoryId, categoryName: category.name, amount, paymentMethod: draftExpenseMethod, description: draftExpenseDescription.trim(), receiptUrl: draftExpenseReceipt, recurring: draftExpenseRecurring }
          : item));
      } else {
        setExpenses((current) => [{
          id: `EXP-${Date.now()}`, date: draftExpenseDate, categoryId, categoryName: category.name, amount,
          paymentMethod: draftExpenseMethod, description: draftExpenseDescription.trim(), receiptUrl: draftExpenseReceipt, recurring: draftExpenseRecurring,
        }, ...current]);
      }
      setDialog(null);
      addNotice(editingExpense ? "Expense updated." : "Expense added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save expense.");
    }
  }

  async function deleteExpense(expense: Expense) {
    try {
      if (databaseConnected) {
        const response = await fetch(`/api/expenses/${expense.id}`, { method: "DELETE" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to delete expense.");
      }
      setExpenses((current) => current.filter((item) => item.id !== expense.id));
      setDialog(null);
      addNotice("Expense deleted.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete expense.");
    }
  }

  function startExpenseCategoryEdit(category: ExpenseCategory | null) {
    setEditingExpenseCategory(category);
    setExpenseCategoryName(category?.name ?? "");
    setFormError("");
    setDialog("expense-category");
  }

  async function saveExpenseCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!expenseCategoryName.trim()) {
      setFormError("Category name is required.");
      return;
    }
    try {
      if (databaseConnected) {
        const response = await fetch(editingExpenseCategory ? `/api/expense-categories/${editingExpenseCategory.id}` : "/api/expense-categories", {
          method: editingExpenseCategory ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: expenseCategoryName.trim() }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to save category.");
        const refreshed = await fetch("/api/expense-categories");
        const refreshedBody = await refreshed.json();
        if (!refreshed.ok) throw new Error(refreshedBody.error ?? "Category saved but refresh failed.");
        setExpenseCategories(refreshedBody.categories as ExpenseCategory[]);
      } else if (editingExpenseCategory) {
        setExpenseCategories((current) => current.map((item) => item.id === editingExpenseCategory.id ? { ...item, name: expenseCategoryName.trim() } : item));
        setExpenses((current) => current.map((item) => item.categoryId === editingExpenseCategory.id ? { ...item, categoryName: expenseCategoryName.trim() } : item));
      } else {
        setExpenseCategories((current) => [...current, { id: Math.max(0, ...current.map((item) => item.id)) + 1, name: expenseCategoryName.trim(), isSystem: false }]);
      }
      setDialog(null);
      addNotice(editingExpenseCategory ? "Expense category updated." : "Expense category added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save category.");
    }
  }

  async function deleteExpenseCategory(category: ExpenseCategory) {
    try {
      if (databaseConnected) {
        const response = await fetch(`/api/expense-categories/${category.id}`, { method: "DELETE" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to delete category.");
      }
      setExpenseCategories((current) => current.filter((item) => item.id !== category.id));
      setDialog(null);
      addNotice("Expense category deleted.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete category.");
    }
  }

  async function saveSupplierPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(paymentAmount);
    if (!selectedSupplier || !Number.isFinite(amount) || amount <= 0 || amount > selectedSupplier.balanceOwed) {
      setFormError("Enter a payment within the supplier’s outstanding balance.");
      return;
    }
    try {
      if (databaseConnected) {
        const response = await fetch(`/api/suppliers/${selectedSupplier.id}/payments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount,
            method: paymentMethod,
            ...(paymentPurchaseId ? { purchaseId: paymentPurchaseId } : {}),
          }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to record payment.");
        await refreshPurchasingData();
      } else {
        setSuppliers((current) => current.map((item) => item.id === selectedSupplier.id ? { ...item, balanceOwed: Math.max(0, item.balanceOwed - amount) } : item));
        if (paymentPurchaseId) setPurchases((current) => current.map((purchase) => purchase.id === paymentPurchaseId
          ? { ...purchase, amountPaid: purchase.amountPaid + amount, paymentStatus: purchase.amountPaid + amount >= purchase.total ? "PAID" : "PARTIAL" }
          : purchase));
      }
      setDialog(null);
      addNotice("Supplier payment recorded.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to record payment.");
    }
  }

  async function saveStoreSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = { ...settingsDraft, logoUrl: settingsLogo ?? settingsDraft.logoUrl };
    try {
      if (databaseConnected) {
        const response = await fetch("/api/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Unable to save store settings.");
        const saved = { ...body.settings, taxRate: Number(body.settings.taxRate) } as StoreSettings;
        setStoreSettings(saved);
        setSettingsDraft(saved);
      } else {
        setStoreSettings(input);
      }
      setSettingsLogo(null);
      addNotice("Store settings saved.");
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "Unable to save store settings.");
    }
  }

  function readImageFile(file: File, callback: (dataUrl: string) => void) {
    if (!file.type.startsWith("image/")) {
      setFormError("Select an image file.");
      return;
    }
    if (file.size > 1_800_000) {
      setFormError("Image must be smaller than 1.8 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setFormError("Unable to read image file.");
        return;
      }
      setFormError("");
      callback(reader.result);
    };
    reader.onerror = () => setFormError("Unable to read image file.");
    reader.readAsDataURL(file);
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
    const rows: string[][] = reportKind === "Sales"
      ? [["Product", "Category", "Units sold", "Revenue", "Estimated profit"], ...reportProductRows.map((product) => [
        product.name, product.category, String(product.unitsSold), product.revenue.toFixed(2), product.estimatedProfit.toFixed(2),
      ])]
      : reportKind === "Purchases"
        ? [["Invoice", "Supplier", "Date", "Status", "Payment status", "Total"], ...(reportData?.purchases ?? purchases).map((purchase) => [
          purchase.invoiceNumber, "supplier" in purchase ? purchase.supplier : purchase.supplierName, String(purchase.date), purchase.status, purchase.paymentStatus, String(purchase.total),
        ])]
        : reportKind === "Supplier balances"
          ? [["Supplier", "Balance owed"], ...(reportData?.supplierBalances ?? suppliers).map((supplier) => [supplier.name, String(supplier.balanceOwed)])]
          : reportKind === "Expenses"
            ? [["Date", "Category", "Description", "Amount"], ...(reportData?.expenses ?? expenses).map((expense) => [
              expense.date, "category" in expense ? expense.category : expense.categoryName, expense.description, String(expense.amount),
            ])]
            : reportKind === "Stock valuation"
              ? [["Product", "SKU", "Category", "Quantity", "Unit cost", "Stock value"], ...(reportData?.stockValuation ?? products).map((product) => [
                product.name, product.sku ?? "", product.category, String("quantity" in product ? product.quantity : product.stock), String("unitCost" in product ? product.unitCost : product.costPrice), String("value" in product ? product.value : product.stock * product.costPrice),
              ])]
              : [["Metric", "Amount"], ["Revenue", String(reportRevenue)], ["Cost of goods", String(reportData?.summary.costOfGoods ?? reportRevenue - reportProfit)], ["Expenses", String(reportData?.summary.expenseTotal ?? filteredExpenseTotal)], ["Net profit", String(reportData?.summary.netProfit ?? reportProfit - filteredExpenseTotal)]];
    const csv = rows.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `northstar-${reportKind.toLowerCase().replaceAll(" ", "-")}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const allNavItems: { name: Page; icon: typeof LayoutDashboard; section: string }[] = [
    { name: "Dashboard", icon: LayoutDashboard, section: "OVERVIEW" },
    { name: "Sales", icon: ShoppingBag, section: "WORKSPACE" },
    { name: "Orders", icon: FileText, section: "WORKSPACE" },
    { name: "Products", icon: Package, section: "WORKSPACE" },
    { name: "Inventory", icon: Activity, section: "WORKSPACE" },
    { name: "Purchases", icon: ShoppingCart, section: "WORKSPACE" },
    { name: "Suppliers", icon: Users, section: "WORKSPACE" },
    { name: "Expenses", icon: Wallet, section: "WORKSPACE" },
    { name: "Reports", icon: BarChart3, section: "MANAGE" },
    { name: "Settings", icon: Settings, section: "MANAGE" },
  ];
  const rolePages: Record<AppRole, Page[]> = {
    ADMIN: ["Dashboard", "Sales", "Orders", "Products", "Inventory", "Purchases", "Suppliers", "Expenses", "Reports", "Settings"],
    MANAGER: ["Dashboard", "Sales", "Orders", "Products", "Inventory", "Purchases", "Suppliers", "Expenses", "Reports"],
    CASHIER: ["Dashboard", "Sales", "Products", "Orders"],
  };
  const navItems = allNavItems.filter((item) => rolePages[databaseRole ?? "ADMIN"].includes(item.name));

  function renderNavigation(mobile = false) {
    const mobilePages: Record<AppRole, Page[]> = {
      ADMIN: ["Dashboard", "Sales", "Products", "Reports", "Settings"],
      MANAGER: ["Dashboard", "Sales", "Products", "Expenses", "Reports"],
      CASHIER: ["Dashboard", "Sales", "Products", "Orders"],
    };
    const shown = mobile
      ? mobilePages[databaseRole ?? "ADMIN"].map((name) => allNavItems.find((item) => item.name === name)).filter((item): item is typeof allNavItems[number] => Boolean(item))
      : navItems;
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
          {storeSettings.logoUrl ? <Image className="sidebar-logo" src={storeSettings.logoUrl} alt={storeSettings.businessName} width={190} height={42} unoptimized /> : <span className="brand-name">{storeSettings.businessName}</span>}
        </button>
        <div className="store-switcher"><span className="store-icon">{storeSettings.businessName.charAt(0).toUpperCase()}</span><span className="store-copy"><strong>{storeSettings.businessName}</strong><small>Downtown store</small></span><ChevronDown size={15} /></div>
        <nav className="sidebar-nav">{renderNavigation()}</nav>
        <div className="sidebar-bottom">
          <div className="help-card"><span className="help-icon"><CircleHelp size={17} /></span><div><strong>Need a hand?</strong><small>Visit our help center</small></div><ChevronRight size={15} /></div>
          <div className="profile-row"><Avatar initials={profileInitials} /><span className="profile-copy"><strong>{profileName}</strong><small>{profileRoleLabel}</small></span><button className="icon-button profile-more" aria-label="Profile options"><Ellipsis size={18} /></button></div>
        </div>
      </aside>
      {mobileMenu && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-toggle" onClick={() => setMobileMenu(true)} aria-label="Open navigation"><Menu size={20} /></button><div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{page}</strong></div></div>
          <div className="topbar-right"><span className="store-open"><span />Store open</span><span className="topbar-divider" /><button className="date-button"><CalendarDays size={15} /><span>{todayShortLabel || "Today"}</span></button><button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button><Avatar small initials={profileInitials} /></div>
        </header>
        <div className="page-content">
          {page === "Dashboard" && <div className="dashboard-page">
            <SectionTitle eyebrow={todayLabel} title={`${greeting}, ${displayName}`} action={<button className="button button-outline" onClick={() => navigate("Reports")}><Download size={15} />Export report</button>} />
            <div className="stats-grid">
              <article className="stat-card stat-card-primary"><div className="stat-heading"><span>Today’s sales</span><span className="stat-icon dark-stat-icon"><Wallet size={17} /></span></div><div className="stat-value">{money(todaySales)}</div><div className="stat-foot"><span className="growth-tag"><ArrowUpRight size={13} />12.8%</span><span>vs. last Saturday</span><span className="stat-period">Today <ChevronDown size={13} /></span></div><div className="stat-sparkline"><svg viewBox="0 0 180 38" preserveAspectRatio="none"><path d="M0 30 C16 27 17 20 30 25 S52 29 62 17 S82 24 95 14 S112 23 126 12 S145 17 155 7 S171 12 180 2" /></svg></div></article>
              <article className="stat-card"><div className="stat-heading"><span>Total orders</span><span className="stat-icon"><ShoppingCart size={17} /></span></div><div className="stat-value">{String(databaseConnected ? totalOrderCount : completedOrders.length + 132).padStart(3, "0")}</div><div className="stat-foot"><span className="growth-tag growth-neutral"><ArrowUpRight size={13} />8.2%</span><span>vs. last Saturday</span></div><div className="stat-mini"><div className="mini-bars">{[26, 40, 30, 48, 36, 58, 42, 65, 50, 72, 60, 84].map((height, i) => <i key={i} style={{ height: `${height}%` }} />)}</div></div></article>
              <article className="stat-card"><div className="stat-heading"><span>Total products</span><span className="stat-icon"><Package size={17} /></span></div><div className="stat-value">{products.length + (databaseConnected ? 0 : 36)}</div><div className="stat-foot"><span className="growth-tag growth-neutral"><ArrowUpRight size={13} />4 new</span><span>this month</span></div><div className="stat-note"><span className="note-dot" />Across {categories.length - 1} categories</div></article>
              <article className="stat-card"><div className="stat-heading"><span>Low stock items</span><span className="stat-icon"><Activity size={17} /></span></div><div className="stat-value">{lowStock + products.filter((product) => product.stock === 0).length}<span className="stat-unit"> items</span></div><div className="stat-foot"><span className="stock-alert">Needs attention</span></div><button className="text-link stat-link" onClick={() => navigate(databaseRole === "CASHIER" ? "Products" : "Inventory")}>Review inventory <ArrowUpRight size={14} /></button></article>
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
            <div className={`dashboard-operations-row ${databaseRole === "CASHIER" ? "dashboard-operations-single" : ""}`}>
              <section className="panel dashboard-alert-panel"><div className="panel-heading"><div><p className="eyebrow">REPLENISHMENT</p><h2>Low-stock alerts</h2></div><button className="text-link" onClick={() => navigate(databaseRole === "CASHIER" ? "Products" : "Inventory")}>Review stock <ArrowUpRight size={14} /></button></div>
                <div className="dashboard-alert-list">{products.filter((product) => product.stock <= product.reorderLevel).slice(0, 5).map((product) => <div className="dashboard-alert-item" key={product.id}><span className="product-thumb">{product.emoji}</span><span><strong>{product.name}</strong><small>Reorder at {product.reorderLevel} units</small></span><b className={product.stock === 0 ? "stock-zero" : "stock-low"}>{product.stock === 0 ? "Out" : `${product.stock} left`}</b></div>)}{products.every((product) => product.stock > product.reorderLevel) && <div className="dashboard-empty-line">All products are above their reorder levels.</div>}</div>
              </section>
              {databaseRole !== "CASHIER" && <section className="panel dashboard-expense-panel"><div className="panel-heading"><div><p className="eyebrow">OPERATING COSTS</p><h2>Expenses this month</h2></div><button className="text-link" onClick={() => navigate("Expenses")}>View expenses <ArrowUpRight size={14} /></button></div><div className="dashboard-expense-total">{money(totalExpenses)}</div><span className="dashboard-expense-caption">{expenses.length} recorded expenses</span></section>}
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

          {page === "Inventory" && <div className="inventory-page">
            <SectionTitle eyebrow="STOCK CONTROL" title="Inventory" action={<button className="button button-accent" onClick={() => { setFormError(""); setDraftProductId(String(products[0]?.id ?? "")); setDraftDirection("ADD"); setDraftQuantity("1"); setDraftReason("CORRECTION"); setDraftNote(""); setDialog("adjustment"); }}><Plus size={15} />Adjust stock</button>} />
            <div className="inventory-overview">
              <article className="panel inventory-overview-card"><span className="inventory-icon"><Package size={18} /></span><span><small>Active SKUs</small><strong>{products.length}</strong></span></article>
              <article className="panel inventory-overview-card"><span className="inventory-icon inventory-alert"><Activity size={18} /></span><span><small>Low / out of stock</small><strong>{lowStock + outOfStock}</strong></span></article>
              <article className="panel inventory-overview-card"><span className="inventory-icon"><Wallet size={18} /></span><span><small>Stock value</small><strong>{money(products.reduce((sum, product) => sum + product.stock * product.costPrice, 0))}</strong></span></article>
            </div>
            <section className="panel products-table-panel"><div className="panel-heading"><div><p className="eyebrow">CURRENT ON-HAND STOCK</p><h2>Stock list</h2></div><label className="search-field inventory-search"><Search size={15} /><input placeholder="Find a product..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>QUANTITY</th><th>REORDER LEVEL</th><th>UNIT COST</th><th>STOCK VALUE</th><th>STATUS</th><th></th></tr></thead><tbody>
                {products.filter((product) => product.name.toLowerCase().includes(tableSearch.toLowerCase())).map((product, index) => <tr key={product.id}><td><span className="product-cell"><span className={`product-thumb thumb-${index % 4}`}>{product.emoji}</span><span><strong>{product.name}</strong><small>{product.sku}</small></span></span></td><td className="amount-cell">{product.stock} units</td><td>{product.reorderLevel} units</td><td>{money(product.costPrice)}</td><td className="amount-cell">{money(product.stock * product.costPrice)}</td><td><span className={`status-pill ${product.stock === 0 ? "status-muted" : product.stock <= product.reorderLevel ? "status-low" : ""}`}><span />{product.stock === 0 ? "Out of stock" : product.stock <= product.reorderLevel ? "Low" : "In stock"}</span></td><td><button className="button button-outline table-action" onClick={() => { setFormError(""); setDraftProductId(String(product.id)); setDraftDirection("ADD"); setDraftQuantity("1"); setDraftReason("CORRECTION"); setDraftNote(""); setDialog("adjustment"); }}>Adjust</button></td></tr>)}
              </tbody></table></div>
            </section>
            <section className="panel movement-panel"><div className="panel-heading"><div><p className="eyebrow">AUDIT TRAIL</p><h2>Stock movement log</h2></div><span className="muted-cell">Latest {Math.min(inventoryMovements.length, 100)} movements</span></div><div className="table-scroll"><table className="data-table"><thead><tr><th>DATE</th><th>PRODUCT</th><th>TYPE</th><th>QUANTITY</th><th>USER</th><th>NOTE</th></tr></thead><tbody>{inventoryMovements.slice(0, 40).map((movement) => <tr key={movement.id}><td className="muted-cell">{new Date(movement.createdAt).toLocaleString()}</td><td>{movement.productName}</td><td><span className="category-label">{movement.reason}</span></td><td className={movement.quantity < 0 ? "stock-low" : "amount-cell"}>{movement.quantity > 0 ? "+" : ""}{movement.quantity}</td><td>{movement.user}</td><td>{movement.note || "—"}</td></tr>)}</tbody></table>{inventoryMovements.length === 0 && <div className="empty-state"><Activity size={22} /><strong>No stock movements yet</strong><span>Adjustments, sales, receipts and returns appear here.</span></div>}</div></section>
          </div>}

          {page === "Purchases" && <div className="purchases-page">
            <SectionTitle eyebrow="SUPPLIER ORDERS" title="Purchases" action={<button className="button button-accent" onClick={() => startPurchaseEdit(null)}><Plus size={15} />New purchase</button>} />
            <div className="purchase-summary-cards"><article className="panel purchase-summary"><span><small>Purchase value</small><strong>{money(totalPurchases)}</strong></span><Package size={18} /></article><article className="panel purchase-summary"><span><small>Pending receipts</small><strong>{purchases.filter((purchase) => purchase.status === "PENDING").length}</strong></span><Clock3 size={18} /></article><article className="panel purchase-summary"><span><small>Supplier balance</small><strong>{money(suppliers.reduce((sum, supplier) => sum + supplier.balanceOwed, 0))}</strong></span><Wallet size={18} /></article></div>
            <section className="panel products-table-panel"><div className="panel-heading purchase-toolbar"><div><p className="eyebrow">PURCHASE REGISTER</p><h2>Purchase list</h2></div><div className="table-toolbar"><label className="search-field"><Search size={15} /><input placeholder="Invoice or supplier" value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label><select className="select-small" value={purchaseStatusFilter} onChange={(event) => setPurchaseStatusFilter(event.target.value)} aria-label="Filter purchase status"><option value="ALL">All statuses</option><option value="PENDING">Pending</option><option value="RECEIVED">Received</option><option value="CANCELLED">Cancelled</option></select><select className="select-small" value={purchaseSupplierFilter} onChange={(event) => setPurchaseSupplierFilter(event.target.value)} aria-label="Filter purchase supplier"><option value="ALL">All suppliers</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}</select></div><div className="date-filter-row"><label>From<input type="date" value={purchaseFrom} onChange={(event) => setPurchaseFrom(event.target.value)} /></label><label>To<input type="date" value={purchaseTo} onChange={(event) => setPurchaseTo(event.target.value)} /></label></div></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>INVOICE</th><th>DATE</th><th>SUPPLIER</th><th>ITEMS</th><th>TOTAL</th><th>PAYMENT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{filteredPurchases.map((purchase) => <tr key={purchase.id}><td><button className="order-link" onClick={() => { setSelectedPurchase(purchase); setFormError(""); setDialog("purchase-detail"); }}>{purchase.invoiceNumber}</button></td><td>{purchase.date}</td><td>{purchase.supplierName}</td><td>{purchase.items.reduce((sum, item) => sum + item.quantity, 0)} units</td><td className="amount-cell">{money(purchase.total)}</td><td><span className="category-label">{purchase.paymentStatus}</span></td><td><span className={`status-pill ${purchase.status === "CANCELLED" ? "status-muted" : purchase.status === "PENDING" ? "status-low" : ""}`}><span />{purchase.status}</span></td><td><div className="purchase-row-actions">{purchase.status === "PENDING" && <><button className="text-link" onClick={() => startPurchaseEdit(purchase)} disabled={purchase.amountPaid > 0}>Edit</button><button className="text-link" onClick={() => changePurchaseStatus(purchase, "receive")}>Receive</button>{purchase.amountPaid === 0 && <><button className="text-link" onClick={() => { setSelectedPurchase(purchase); setDialog("confirm-purchase-cancel"); }}>Cancel</button><button className="icon-button tiny delete-button" aria-label={`Delete ${purchase.invoiceNumber}`} onClick={() => { setSelectedPurchase(purchase); setDialog("confirm-purchase-delete"); }}><X size={15} /></button></>}</>}{purchase.status === "RECEIVED" && <button className="text-link" onClick={() => { setSelectedPurchase(purchase); setPurchaseReturnQuantities({}); setFormError(""); setDialog("purchase-return"); }}>Return stock</button>}</div></td></tr>)}</tbody></table>{filteredPurchases.length === 0 && <div className="empty-state"><ShoppingCart size={22} /><strong>No purchases found</strong><span>Create a purchase to replenish stock.</span></div>}</div>
            </section>
          </div>}

          {page === "Suppliers" && <div className="suppliers-page">
            <SectionTitle eyebrow="VENDOR DIRECTORY" title="Suppliers" action={<button className="button button-accent" onClick={() => startSupplierEdit(null)}><Plus size={15} />Add supplier</button>} />
            <div className="supplier-summary-card panel"><span className="summary-small-icon"><Wallet size={17} /></span><span><small>Total outstanding balance</small><strong>{money(suppliers.reduce((sum, supplier) => sum + supplier.balanceOwed, 0))}</strong></span><span className="summary-caption">{suppliers.length} active suppliers</span></div>
            <section className="panel products-table-panel"><div className="panel-heading"><div><p className="eyebrow">SUPPLIER DIRECTORY</p><h2>All suppliers</h2></div><label className="search-field inventory-search"><Search size={15} /><input placeholder="Search suppliers..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label></div><div className="table-scroll"><table className="data-table"><thead><tr><th>SUPPLIER</th><th>CONTACT</th><th>ADDRESS</th><th>OPEN BALANCE</th><th>ACTIONS</th></tr></thead><tbody>{suppliers.filter((supplier) => `${supplier.name} ${supplier.email} ${supplier.phone}`.toLowerCase().includes(tableSearch.toLowerCase())).map((supplier) => <tr key={supplier.id}><td><strong>{supplier.name}</strong></td><td><span className="supplier-contact">{supplier.email || "—"}<small>{supplier.phone || "No phone"}</small></span></td><td>{supplier.address || "—"}</td><td className="amount-cell">{money(supplier.balanceOwed)}</td><td><div className="row-actions"><button className="text-link" onClick={() => { setSelectedSupplier(supplier); setPaymentAmount(""); setPaymentPurchaseId(""); setFormError(""); setDialog("supplier-payment"); }}>Record payment</button><button className="icon-button tiny" aria-label={`Edit ${supplier.name}`} onClick={() => startSupplierEdit(supplier)}><Settings size={15} /></button><button className="icon-button tiny delete-button" aria-label={`Delete ${supplier.name}`} onClick={() => { setSelectedSupplier(supplier); setDialog("confirm-supplier-delete"); }}><X size={15} /></button></div></td></tr>)}</tbody></table>{suppliers.length === 0 && <div className="empty-state"><Users size={22} /><strong>No suppliers yet</strong><span>Add a supplier to start tracking purchases.</span></div>}</div></section>
          </div>}

          {page === "Expenses" && <div className="expenses-page">
            <SectionTitle eyebrow="OPERATING COSTS" title="Expenses" action={<div className="section-actions"><button className="button button-outline" onClick={() => startExpenseCategoryEdit(null)}><Tag size={15} />Categories</button><button className="button button-accent" onClick={() => startExpenseEdit(null)}><Plus size={15} />Add expense</button></div>} />
            <div className="expense-total-card"><span><small>Expenses in selected range</small><strong>{money(filteredExpenseTotal)}</strong></span><span className="expense-total-note">{filteredExpenses.length} entries</span></div>
            <section className="panel products-table-panel"><div className="panel-heading expense-toolbar"><div><p className="eyebrow">EXPENSE REGISTER</p><h2>All expenses</h2></div><div className="table-toolbar"><label className="search-field"><Search size={15} /><input placeholder="Search expenses..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label><select className="select-small" value={expenseCategoryFilter} onChange={(event) => setExpenseCategoryFilter(event.target.value)} aria-label="Filter expense category"><option value="ALL">All categories</option>{expenseCategories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></div><div className="date-filter-row"><label>From<input type="date" value={expenseFrom} onChange={(event) => setExpenseFrom(event.target.value)} /></label><label>To<input type="date" value={expenseTo} onChange={(event) => setExpenseTo(event.target.value)} /></label></div></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>DATE</th><th>CATEGORY</th><th>DESCRIPTION</th><th>PAYMENT</th><th>RECURRING</th><th>AMOUNT</th><th></th></tr></thead><tbody>{filteredExpenses.map((expense) => <tr key={expense.id}><td>{expense.date}</td><td><span className="category-label">{expense.categoryName}</span></td><td>{expense.description}{expense.receiptUrl && <a className="receipt-link" href={expense.receiptUrl} target="_blank" rel="noreferrer">Receipt</a>}</td><td>{expense.paymentMethod.replace("_", " ")}</td><td>{expense.recurring ? <span className="status-pill"><span />Monthly</span> : "—"}</td><td className="amount-cell">{money(expense.amount)}</td><td><div className="row-actions"><button className="icon-button tiny" aria-label={`Edit ${expense.description}`} onClick={() => startExpenseEdit(expense)}><Settings size={15} /></button><button className="icon-button tiny delete-button" aria-label={`Delete ${expense.description}`} onClick={() => { setEditingExpense(expense); setDialog("confirm-expense-delete"); }}><X size={15} /></button></div></td></tr>)}</tbody></table>{filteredExpenses.length === 0 && <div className="empty-state"><Wallet size={22} /><strong>No expenses found</strong><span>Add an expense or change the selected filters.</span></div>}</div>
            </section>
          </div>}

          {page === "Reports" && <div className="reports-page">
            <div className="print-brand">{storeSettings.logoUrl ? <Image src={storeSettings.logoUrl} alt={storeSettings.businessName} width={190} height={58} unoptimized /> : <strong>{storeSettings.businessName}</strong>}<span>{storeSettings.address}{storeSettings.phone ? ` · ${storeSettings.phone}` : ""}</span></div>
            <SectionTitle eyebrow="INSIGHTS & ANALYTICS" title="Reports" action={<button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Export PDF</button>} />
            <div className="report-filter-bar"><span><CalendarDays size={16} />Report period</span><div className="report-periods">{["Today", "7 days", "30 days", "Custom"].map((item) => <button key={item} className={reportPeriod === item ? "report-period active" : "report-period"} onClick={() => { setReportPeriod(item); if (databaseConnected) void loadReportData(item, reportFrom, reportTo); }}>{item}</button>)}</div>{reportPeriod === "Custom" && <div className="custom-date-range"><label>From<input type="date" value={reportFrom} onChange={(event) => { const value = event.target.value; setReportFrom(value); if (databaseConnected) void loadReportData("Custom", value, reportTo); }} /></label><label>To<input type="date" value={reportTo} onChange={(event) => { const value = event.target.value; setReportTo(value); if (databaseConnected) void loadReportData("Custom", reportFrom, value); }} /></label></div>}<button className="button button-accent report-export" onClick={exportReportCsv}><Download size={15} />Export CSV</button></div>
            <div className="report-kind-tabs" role="tablist" aria-label="Report type">{["Sales", "Purchases", "Supplier balances", "Expenses", "Stock valuation", "Profit & Loss"].map((item) => <button key={item} role="tab" aria-selected={reportKind === item} className={reportKind === item ? "report-kind-tab active" : "report-kind-tab"} onClick={() => setReportKind(item)}>{item}</button>)}</div>
            {reportError && <p className="report-error" role="alert">{reportError}</p>}
            {reportLoading && <div className="loading-banner"><span />Updating report data…</div>}
            {reportKind === "Sales" && <>
            <div className="report-stats"><div className="report-stat"><span>Total revenue</span><strong>{money(reportRevenue)}</strong><small><ArrowUpRight size={13} /> {reportData ? "Completed sales in selected period" : "14.6% vs. previous period"}</small></div><div className="report-stat"><span>Orders completed</span><strong>{reportOrderCount}</strong><small><ArrowUpRight size={13} /> {reportData ? "Completed sales in selected period" : "8.2% vs. previous period"}</small></div><div className="report-stat"><span>Avg. order value</span><strong>{money(reportOrderCount ? reportRevenue / reportOrderCount : 0)}</strong><small><ArrowUpRight size={13} /> {reportData ? "Revenue per completed order" : "3.1% vs. previous period"}</small></div><div className="report-stat"><span>Estimated profit</span><strong>{money(reportProfit)}</strong><small>{reportData ? "Uses stored unit costs where available" : "38% average margin"}</small></div></div>
            <div className="reports-charts"><section className="panel report-chart-panel"><div className="panel-heading"><div><p className="eyebrow">REVENUE TRENDS</p><h2>Sales over time</h2></div><span className="growth-tag">{reportPeriod}</span></div><div className="report-line-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={reportData ? reportSalesSeries : salesSeries} margin={{ top: 10, right: 15, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="#eeefeb" strokeDasharray="3 5" /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} dy={12} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} tickFormatter={(value: number) => `$${value}`} /><Tooltip formatter={(value) => [money(Number(value)), "Sales"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /><Line type="monotone" dataKey="sales" stroke="#D2FF4C" strokeWidth={3} dot={false} /></LineChart></ResponsiveContainer></div></section>
              <section className="panel report-chart-panel"><div className="panel-heading"><div><p className="eyebrow">BEST PERFORMERS</p><h2>Products by revenue</h2></div><button className="icon-button tiny" aria-label="Product chart options"><Ellipsis size={18} /></button></div><div className="bar-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={reportProductRows.slice(0, 5).map((product) => ({ name: product.name.split(" ").slice(0, 2).join(" "), sales: product.revenue }))} layout="vertical" margin={{ top: 0, right: 12, left: 3, bottom: 0 }}><CartesianGrid horizontal={false} stroke="#eeefeb" /><XAxis type="number" hide /><YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#777970", fontSize: 11 }} width={74} /><Tooltip formatter={(value) => [money(Number(value)), "Revenue"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /><Bar dataKey="sales" fill="#D2FF4C" radius={[0, 5, 5, 0]} barSize={13} /></BarChart></ResponsiveContainer></div></section></div>
            <section className="panel product-report-panel"><div className="panel-heading"><div><p className="eyebrow">PERFORMANCE BREAKDOWN</p><h2>Product-wise report</h2></div><button className="text-link" onClick={exportReportCsv}>Download CSV <Download size={14} /></button></div><div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>CATEGORY</th><th>UNITS SOLD</th><th>REVENUE</th><th>EST. PROFIT</th></tr></thead><tbody>{reportProductRows.map((product, index) => { const catalogItem = products.find((item) => item.name === product.name); return <tr key={product.name}><td><span className="product-cell"><span className={`product-thumb thumb-${index % 4}`}>{catalogItem?.emoji ?? "📦"}</span><span><strong>{product.name}</strong><small>{catalogItem?.sku ?? "Sample data"}</small></span></span></td><td>{product.category}</td><td>{product.unitsSold}</td><td className="amount-cell">{money(product.revenue)}</td><td>{money(product.estimatedProfit)}</td></tr>; })}</tbody></table></div></section>
            <section className="panel category-report-panel"><div className="panel-heading"><div><p className="eyebrow">CATEGORY BREAKDOWN</p><h2>Category-wise report</h2></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>CATEGORY</th><th>UNITS SOLD</th><th>REVENUE</th></tr></thead><tbody>{reportCategoryRows.map((categoryRow) => <tr key={categoryRow.category}><td>{categoryRow.category}</td><td>{categoryRow.unitsSold}</td><td className="amount-cell">{money(categoryRow.revenue)}</td></tr>)}</tbody></table></div></section>
            </>}
            {reportKind === "Purchases" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">PROCUREMENT</p><h2>Purchase report</h2></div><strong>{money(reportData?.summary.purchases ?? totalPurchases)} total</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>INVOICE</th><th>DATE</th><th>SUPPLIER</th><th>STATUS</th><th>PAYMENT</th><th>TOTAL</th></tr></thead><tbody>{(reportData?.purchases ?? purchases).map((purchase) => <tr key={purchase.invoiceNumber}><td>{purchase.invoiceNumber}</td><td>{purchase.date}</td><td>{"supplier" in purchase ? purchase.supplier : purchase.supplierName}</td><td>{purchase.status}</td><td>{purchase.paymentStatus}</td><td className="amount-cell">{money(purchase.total)}</td></tr>)}</tbody></table></div></section>}
            {reportKind === "Supplier balances" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">PAYABLES</p><h2>Supplier balances</h2></div><strong>{money((reportData?.supplierBalances ?? suppliers).reduce((sum, supplier) => sum + supplier.balanceOwed, 0))} outstanding</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>SUPPLIER</th><th>OPEN BALANCE</th></tr></thead><tbody>{(reportData?.supplierBalances ?? suppliers).map((supplier) => <tr key={supplier.id}><td>{supplier.name}</td><td className="amount-cell">{money(supplier.balanceOwed)}</td></tr>)}</tbody></table></div></section>}
            {reportKind === "Expenses" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">OPERATING COSTS</p><h2>Expense report</h2></div><strong>{money(reportData?.summary.expenseTotal ?? filteredExpenseTotal)} total</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>DATE</th><th>CATEGORY</th><th>DESCRIPTION</th><th>AMOUNT</th></tr></thead><tbody>{(reportData?.expenses ?? expenses).map((expense) => <tr key={expense.id}><td>{expense.date}</td><td>{"category" in expense ? expense.category : expense.categoryName}</td><td>{expense.description}</td><td className="amount-cell">{money(expense.amount)}</td></tr>)}</tbody></table></div></section>}
            {reportKind === "Stock valuation" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">CURRENT INVENTORY</p><h2>Stock valuation</h2></div><strong>{money(reportData?.summary.stockValue ?? products.reduce((sum, product) => sum + product.stock * product.costPrice, 0))} total value</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>SKU</th><th>CATEGORY</th><th>QUANTITY</th><th>UNIT COST</th><th>VALUE</th></tr></thead><tbody>{(reportData?.stockValuation ?? products).map((product) => <tr key={product.id}><td>{product.name}</td><td>{product.sku}</td><td>{product.category}</td><td>{'quantity' in product ? product.quantity : product.stock}</td><td>{money('unitCost' in product ? product.unitCost : product.costPrice)}</td><td className="amount-cell">{money('value' in product ? product.value : product.stock * product.costPrice)}</td></tr>)}</tbody></table></div></section>}
            {reportKind === "Profit & Loss" && <div className="report-stats pnl-stats"><div className="report-stat"><span>Revenue</span><strong>{money(reportData?.summary.grossRevenue ?? reportRevenue)}</strong></div><div className="report-stat"><span>Cost of goods</span><strong>{money(reportData?.summary.costOfGoods ?? reportRevenue - reportProfit)}</strong></div><div className="report-stat"><span>Operating expenses</span><strong>{money(reportData?.summary.expenseTotal ?? filteredExpenseTotal)}</strong></div><div className="report-stat pnl-total"><span>Net profit</span><strong>{money(reportData?.summary.netProfit ?? reportProfit - filteredExpenseTotal)}</strong><small>Revenue less cost of goods and expenses</small></div></div>}
          </div>}

          {page === "Settings" && <div className="settings-page"><SectionTitle eyebrow="YOUR WORKSPACE" title="Settings" /><div className="settings-layout"><section className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">STORE PROFILE</p><h2>Business information</h2></div></div>
            <div className="database-connection"><div><strong>MySQL database</strong><small>{databaseConnected ? "Connected · operational data is stored in your database" : "Connect to switch from sample data to your database"}</small></div>{databaseConnected ? <button className="button button-outline" onClick={disconnectDatabase}><LogOut size={14} />Disconnect</button> : <form onSubmit={connectToDatabase}><input type="email" required value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} aria-label="Database account email" placeholder="Email" /><input type="password" required value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} aria-label="Database account password" placeholder="Password" /><button className="button button-accent" disabled={connecting}>{connecting ? "Connecting…" : "Connect database"}</button></form>}{connectionError && <p className="connection-error" role="alert">{connectionError}</p>}</div>
            <form className="settings-business-form" onSubmit={saveStoreSettings}>
              <div className="store-profile"><span className="store-profile-mark">{settingsLogo || settingsDraft.logoUrl ? <Image src={settingsLogo ?? settingsDraft.logoUrl ?? ""} alt="Business logo preview" width={43} height={43} unoptimized /> : settingsDraft.businessName.slice(0, 1).toUpperCase()}</span><div><strong>{settingsDraft.businessName || "Your business"}</strong><small>Business logo · PNG, JPG or WebP up to 1.8 MB</small></div><label className="button button-outline logo-upload-button"><Upload size={15} />Upload logo<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) readImageFile(file, setSettingsLogo); event.currentTarget.value = ""; }} /></label></div>
              {formError && <p className="form-error" role="alert">{formError}</p>}
              <label className="settings-label">Business name<input required value={settingsDraft.businessName} onChange={(event) => setSettingsDraft((current) => ({ ...current, businessName: event.target.value }))} /></label>
              <label className="settings-label">Business address<input value={settingsDraft.address} onChange={(event) => setSettingsDraft((current) => ({ ...current, address: event.target.value }))} /></label>
              <div className="settings-two-col"><label className="settings-label">Phone<input value={settingsDraft.phone} onChange={(event) => setSettingsDraft((current) => ({ ...current, phone: event.target.value }))} /></label><label className="settings-label">Currency<select value={settingsDraft.currency} onChange={(event) => setSettingsDraft((current) => ({ ...current, currency: event.target.value }))}><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option><option value="GBP">GBP — British Pound</option><option value="CAD">CAD — Canadian Dollar</option><option value="AUD">AUD — Australian Dollar</option></select></label></div>
              <label className="settings-label settings-tax-label">Tax rate (%)<input type="number" min="0" max="100" step="0.01" value={settingsDraft.taxRate} onChange={(event) => setSettingsDraft((current) => ({ ...current, taxRate: Number(event.target.value) }))} /></label>
              {connectionError && <p className="form-error" role="alert">{connectionError}</p>}
              <div className="settings-form-actions"><button className="button button-accent" type="submit">Save business settings</button></div>
            </form>
          </section></div></div>}

        </div>
        <footer className="app-footer"><span>© 2026 Northstar Goods</span><span>Made for the little things that make a big difference <span className="footer-spark">✳</span></span><span>v1.0.0 <span className="footer-status"><i />All systems normal</span></span></footer>
      </div>
      <nav className="mobile-nav">{renderNavigation(true)}</nav>
      {notice && <div className="toast"><span className="toast-check"><Check size={14} /></span>{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}

      {dialog === "product" && <Modal title={editingProduct ? "Edit product" : "Add a product"} onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveProduct}><label>Product name<input autoFocus value={draftName} onChange={(event) => setDraftName(event.target.value)} placeholder="e.g. Handmade ceramic bowl" /></label><label>Category<select value={draftCategory} onChange={(event) => setDraftCategory(event.target.value)}>{Array.from(new Set([...categories.filter((item) => item !== "All items"), "Home", "Accessories", "Wellness", "Stationery"])).map((item) => <option key={item}>{item}</option>)}</select></label><div className="form-grid"><label>Price<input type="number" min="0.01" step="0.01" value={draftPrice} onChange={(event) => setDraftPrice(event.target.value)} placeholder="0.00" /></label><label>Cost price<input type="number" min="0" step="0.01" value={draftCostPrice} onChange={(event) => setDraftCostPrice(event.target.value)} placeholder="0.00" /></label><label>Stock quantity<input type="number" min="0" step="1" value={draftStock} onChange={(event) => setDraftStock(event.target.value)} placeholder="0" disabled={Boolean(editingProduct)} />{editingProduct && <small>Use Inventory for audited stock adjustments.</small>}</label><label>Reorder level<input type="number" min="0" step="1" value={draftReorderLevel} onChange={(event) => setDraftReorderLevel(event.target.value)} /></label></div>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingProduct ? "Save changes" : "Add product"}</button></div></form>
      </Modal>}
      {dialog === "checkout" && <Modal title="Complete your sale" onClose={() => setDialog(null)}><div className="checkout-modal-total"><span>Total due</span><strong>{money(cartTotal)}</strong></div><p className="modal-label">Choose a payment method</p><div className="payment-options"><button className={payment === "Card" ? "payment-option selected" : "payment-option"} onClick={() => setPayment("Card")}><CreditCard size={20} /><strong>Card</strong><small>Credit or debit</small>{payment === "Card" && <Check size={15} className="payment-check" />}</button><button className={payment === "Cash" ? "payment-option selected" : "payment-option"} onClick={() => setPayment("Cash")}><Banknote size={20} /><strong>Cash</strong><small>In-person payment</small>{payment === "Cash" && <Check size={15} className="payment-check" />}</button></div><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Back to order</button><button className="button button-accent" disabled={processingSale} onClick={completeCheckout}>{processingSale ? "Processing…" : `Charge ${money(cartTotal)}`} <ChevronRight size={16} /></button></div></Modal>}
      {dialog === "receipt" && selectedOrder && <Modal title="Sale complete" onClose={() => setDialog(null)}><div className="print-brand receipt-brand">{storeSettings.logoUrl ? <Image src={storeSettings.logoUrl} alt={storeSettings.businessName} width={190} height={58} unoptimized /> : <strong>{storeSettings.businessName}</strong>}<span>{storeSettings.address}{storeSettings.phone ? ` · ${storeSettings.phone}` : ""}</span></div><div className="receipt-success"><span><Check size={22} /></span><strong>Payment received</strong><small>{selectedOrder.id} · {selectedOrder.date}</small></div><div className="receipt-items">{selectedOrder.items.map((item) => <div key={item.name}><span>{item.quantity} × {item.name}</span><strong>{money(item.quantity * item.price)}</strong></div>)}<div><span>Payment · {selectedOrder.payment}</span><strong>{money(selectedOrder.total)}</strong></div></div><div className="modal-actions"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Print receipt</button><button className="button button-accent" onClick={() => setDialog(null)}>Done <Check size={15} /></button></div></Modal>}
      {dialog === "order" && selectedOrder && <Modal title={`Order ${selectedOrder.id}`} onClose={() => setDialog(null)}><div className="print-brand receipt-brand">{storeSettings.logoUrl ? <Image src={storeSettings.logoUrl} alt={storeSettings.businessName} width={190} height={58} unoptimized /> : <strong>{storeSettings.businessName}</strong>}<span>{storeSettings.address}{storeSettings.phone ? ` · ${storeSettings.phone}` : ""}</span></div><div className="order-detail-meta"><span><CalendarDays size={14} />{selectedOrder.date}</span><span><CreditCard size={14} />{selectedOrder.payment}</span><span className={`status-pill ${selectedOrder.status === "Refunded" ? "status-muted" : ""}`}><span />{selectedOrder.status}</span></div><div className="receipt-items">{selectedOrder.items.map((item) => <div key={item.name}><span>{item.quantity} × {item.name}</span><strong>{money(item.quantity * item.price)}</strong></div>)}<div className="receipt-total"><span>Order total</span><strong>{money(selectedOrder.total)}</strong></div></div><div className="modal-actions"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Print</button><button className="button button-danger" onClick={() => setDialog("delete-order")}>Delete order</button>{selectedOrder.status === "Completed" && <button className="button button-danger" onClick={() => setDialog("refund")}>Refund order</button>}</div></Modal>}
      {dialog === "refund" && selectedOrder && <Modal title="Refund this order?" onClose={() => setDialog("order")}><p className="confirm-copy">This will mark <strong>{selectedOrder.id}</strong> as refunded and return the sold items to your inventory. This action can’t be undone.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog("order")}>Keep order</button><button className="button button-danger" onClick={() => refundOrder(selectedOrder)}>Confirm refund</button></div></Modal>}
      {dialog === "delete-product" && editingProduct && <Modal title="Delete this product?" onClose={() => setDialog(null)}><p className="confirm-copy">Remove <strong>{editingProduct.name}</strong> from your catalog? This product won’t be available for new sales.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep product</button><button className="button button-danger" onClick={() => deleteProduct(editingProduct)}>Delete product</button></div></Modal>}
      {dialog === "delete-order" && selectedOrder && <Modal title="Delete this order?" onClose={() => setDialog("order")}><p className="confirm-copy">Permanently remove <strong>{selectedOrder.id}</strong>?{selectedOrder.status === "Completed" ? " Its sold items will be returned to inventory." : " This order has already been refunded."}</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog("order")}>Keep order</button><button className="button button-danger" onClick={() => deleteOrder(selectedOrder)}>Delete order</button></div></Modal>}
      {dialog === "adjustment" && <Modal title="Adjust stock" onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveAdjustment}><label>Product<select value={draftProductId} onChange={(event) => setDraftProductId(event.target.value)}>{products.map((product) => <option value={product.id} key={product.id}>{product.name} · {product.stock} in stock</option>)}</select></label><div className="form-grid"><label>Adjustment<select value={draftDirection} onChange={(event) => setDraftDirection(event.target.value)}><option value="ADD">Add stock</option><option value="REMOVE">Remove stock</option></select></label><label>Quantity<input type="number" min="1" step="1" value={draftQuantity} onChange={(event) => setDraftQuantity(event.target.value)} /></label></div><label>Reason<select value={draftReason} onChange={(event) => setDraftReason(event.target.value)}><option value="DAMAGED">Damaged</option><option value="EXPIRED">Expired</option><option value="LOST">Lost</option><option value="CORRECTION">Correction</option></select></label><label>Note (optional)<textarea value={draftNote} onChange={(event) => setDraftNote(event.target.value)} rows={2} placeholder="Add context for this adjustment" /></label>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">Save adjustment</button></div></form>
      </Modal>}
      {dialog === "supplier" && <Modal title={editingSupplier ? "Edit supplier" : "Add supplier"} onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveSupplier}><label>Supplier name<input autoFocus required value={draftSupplierName} onChange={(event) => setDraftSupplierName(event.target.value)} /></label><div className="form-grid"><label>Phone<input value={draftSupplierPhone} onChange={(event) => setDraftSupplierPhone(event.target.value)} /></label><label>Email<input type="email" value={draftSupplierEmail} onChange={(event) => setDraftSupplierEmail(event.target.value)} /></label></div><label>Address<input value={draftSupplierAddress} onChange={(event) => setDraftSupplierAddress(event.target.value)} /></label>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingSupplier ? "Save supplier" : "Add supplier"}</button></div></form>
      </Modal>}
      {dialog === "purchase" && <Modal title={editingPurchase ? "Edit purchase" : "New purchase"} onClose={() => setDialog(null)} wide>
        <form className="product-form" onSubmit={savePurchase}><div className="form-grid"><label>Supplier<select required value={draftPurchaseSupplier} onChange={(event) => setDraftPurchaseSupplier(event.target.value)}><option value="">Select supplier</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}</select></label><label>Invoice number<input required value={draftPurchaseInvoice} onChange={(event) => setDraftPurchaseInvoice(event.target.value)} /></label><label>Purchase date<input type="date" required value={draftPurchaseDate} onChange={(event) => setDraftPurchaseDate(event.target.value)} /></label><label>Initial payment<input type="number" min="0" step="0.01" value={draftPurchasePayment} onChange={(event) => setDraftPurchasePayment(event.target.value)} /></label></div><div className="purchase-lines-heading"><strong>Products</strong><button type="button" className="text-link" onClick={() => setPurchaseLines((current) => [...current, { productId: "", quantity: "1", costPrice: "" }])}><Plus size={14} />Add line</button></div>{purchaseLines.map((line, index) => <div className="purchase-line" key={index}><label>Product<select value={line.productId} onChange={(event) => updatePurchaseLine(index, { productId: event.target.value })}><option value="">Select product</option>{products.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}</select></label><label>Quantity<input type="number" min="1" step="1" value={line.quantity} onChange={(event) => updatePurchaseLine(index, { quantity: event.target.value })} /></label><label>Unit cost<input type="number" min="0.01" step="0.01" value={line.costPrice} onChange={(event) => updatePurchaseLine(index, { costPrice: event.target.value })} /></label>{purchaseLines.length > 1 && <button type="button" className="icon-button tiny delete-button" aria-label="Remove purchase line" onClick={() => setPurchaseLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}><X size={15} /></button>}</div>)}{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingPurchase ? "Save purchase" : "Create purchase"}</button></div></form>
      </Modal>}
      {dialog === "purchase-detail" && selectedPurchase && <Modal title={`Purchase ${selectedPurchase.invoiceNumber}`} onClose={() => setDialog(null)}><div className="order-detail-meta"><span><CalendarDays size={14} />{selectedPurchase.date}</span><span>{selectedPurchase.supplierName}</span><span className="status-pill"><span />{selectedPurchase.status}</span></div><div className="receipt-items">{selectedPurchase.items.map((item, index) => <div key={`${item.productId}-${index}`}><span>{item.quantity} × {item.productName}</span><strong>{money(item.quantity * item.costPrice)}</strong></div>)}<div><span>Total · {selectedPurchase.paymentStatus}</span><strong>{money(selectedPurchase.total)}</strong></div><div><span>Paid</span><strong>{money(selectedPurchase.amountPaid)}</strong></div><div><span>Remaining</span><strong>{money(Math.max(0, selectedPurchase.total - selectedPurchase.amountPaid))}</strong></div></div><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Close</button>{selectedPurchase.status === "PENDING" && <button className="button button-accent" onClick={() => changePurchaseStatus(selectedPurchase, "receive")}>Mark received</button>}</div></Modal>}
      {dialog === "purchase-return" && selectedPurchase && <Modal title="Return purchase items" onClose={() => setDialog(null)}><form className="product-form" onSubmit={(event) => { event.preventDefault(); void returnPurchase(selectedPurchase); }}><p className="confirm-copy">Choose quantities to return to <strong>{selectedPurchase.supplierName}</strong>. Returned units will be removed from stock.</p>{selectedPurchase.items.map((item, index) => <label key={`${item.productId}-${index}`}>{item.productName} · {Math.max(0, item.quantity - item.returnedQuantity)} returnable<input type="number" min="0" max={item.quantity - item.returnedQuantity} value={purchaseReturnQuantities[item.id] ?? "0"} onChange={(event) => setPurchaseReturnQuantities((current) => ({ ...current, [item.id]: event.target.value }))} /></label>)}{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">Confirm return</button></div></form></Modal>}
      {dialog === "expense" && <Modal title={editingExpense ? "Edit expense" : "Add expense"} onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveExpense}><div className="form-grid"><label>Date<input type="date" required value={draftExpenseDate} onChange={(event) => setDraftExpenseDate(event.target.value)} /></label><label>Category<select value={draftExpenseCategory} onChange={(event) => setDraftExpenseCategory(event.target.value)}>{expenseCategories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Amount<input type="number" min="0.01" step="0.01" required value={draftExpenseAmount} onChange={(event) => setDraftExpenseAmount(event.target.value)} /></label><label>Payment method<select value={draftExpenseMethod} onChange={(event) => setDraftExpenseMethod(event.target.value)}><option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option></select></label></div><label>Description<input required value={draftExpenseDescription} onChange={(event) => setDraftExpenseDescription(event.target.value)} /></label><label className="checkbox-field"><input type="checkbox" checked={draftExpenseRecurring} onChange={(event) => setDraftExpenseRecurring(event.target.checked)} />Create monthly recurring expense</label>{draftExpenseRecurring && <label>Monthly entry day<input type="number" min="1" max="28" value={draftRecurringDay} onChange={(event) => setDraftRecurringDay(event.target.value)} /></label>}<label className="file-field">Receipt image (optional)<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) readImageFile(file, setDraftExpenseReceipt); event.currentTarget.value = ""; }} />{draftExpenseReceipt && <small>Receipt attached</small>}</label>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingExpense ? "Save expense" : "Add expense"}</button></div></form>
      </Modal>}
      {dialog === "expense-category" && <Modal title="Expense categories" onClose={() => setDialog(null)}><form className="product-form" onSubmit={saveExpenseCategory}><label>{editingExpenseCategory ? "Edit category" : "New category"}<input autoFocus value={expenseCategoryName} onChange={(event) => setExpenseCategoryName(event.target.value)} /></label>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => { setEditingExpenseCategory(null); setExpenseCategoryName(""); setDialog(null); }}>Close</button><button className="button button-accent" type="submit">{editingExpenseCategory ? "Save category" : "Add category"}</button></div></form><div className="category-manage-list">{expenseCategories.map((item) => <div key={item.id}><span>{item.name}{item.isSystem && <small> · system</small>}</span><button className="text-link" disabled={item.isSystem} onClick={() => { setEditingExpenseCategory(item); setExpenseCategoryName(item.name); setFormError(""); }}>Edit</button><button className="icon-button tiny delete-button" disabled={item.isSystem} aria-label={`Delete ${item.name}`} onClick={() => { setEditingExpenseCategory(item); setDialog("confirm-expense-category-delete"); }}><X size={14} /></button></div>)}</div></Modal>}
      {dialog === "supplier-payment" && selectedSupplier && <Modal title={`Record payment · ${selectedSupplier.name}`} onClose={() => setDialog(null)}><form className="product-form" onSubmit={saveSupplierPayment}><p className="payment-balance-note">Outstanding balance: <strong>{money(selectedSupplier.balanceOwed)}</strong></p><label>Purchase (optional)<select value={paymentPurchaseId} onChange={(event) => setPaymentPurchaseId(event.target.value)}><option value="">Apply to supplier balance</option>{purchases.filter((purchase) => purchase.supplierId === selectedSupplier.id && purchase.total > purchase.amountPaid).map((purchase) => <option key={purchase.id} value={purchase.id}>{purchase.invoiceNumber} · due {money(purchase.total - purchase.amountPaid)}</option>)}</select></label><div className="form-grid"><label>Amount<input type="number" min="0.01" max={selectedSupplier.balanceOwed} step="0.01" required value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label><label>Method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option></select></label></div>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">Record payment</button></div></form></Modal>}
      {dialog === "confirm-purchase-delete" && selectedPurchase && <Modal title="Delete this purchase?" onClose={() => setDialog(null)}><p className="confirm-copy">Delete pending purchase <strong>{selectedPurchase.invoiceNumber}</strong>? Received purchases cannot be deleted here.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep purchase</button><button className="button button-danger" onClick={() => changePurchaseStatus(selectedPurchase, "delete")}>Delete purchase</button></div></Modal>}
      {dialog === "confirm-purchase-cancel" && selectedPurchase && <Modal title="Cancel this purchase?" onClose={() => setDialog(null)}><p className="confirm-copy">Cancel pending purchase <strong>{selectedPurchase.invoiceNumber}</strong>? This removes its outstanding amount from the supplier balance.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep purchase</button><button className="button button-danger" onClick={() => changePurchaseStatus(selectedPurchase, "cancel")}>Cancel purchase</button></div></Modal>}
      {dialog === "confirm-supplier-delete" && selectedSupplier && <Modal title="Delete this supplier?" onClose={() => setDialog(null)}><p className="confirm-copy">Delete <strong>{selectedSupplier.name}</strong>? Suppliers with purchases or outstanding balances cannot be removed.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep supplier</button><button className="button button-danger" onClick={() => deleteSupplier(selectedSupplier)}>Delete supplier</button></div></Modal>}
      {dialog === "confirm-expense-delete" && editingExpense && <Modal title="Delete this expense?" onClose={() => setDialog(null)}><p className="confirm-copy">Remove <strong>{editingExpense.description}</strong> from your expense records?</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep expense</button><button className="button button-danger" onClick={() => deleteExpense(editingExpense)}>Delete expense</button></div></Modal>}
      {dialog === "confirm-expense-category-delete" && editingExpenseCategory && <Modal title="Delete this category?" onClose={() => setDialog("expense-category")}><p className="confirm-copy">Delete expense category <strong>{editingExpenseCategory.name}</strong>? Categories in use cannot be removed.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog("expense-category")}>Keep category</button><button className="button button-danger" onClick={() => deleteExpenseCategory(editingExpenseCategory)}>Delete category</button></div></Modal>}
    </main>
  );
}
