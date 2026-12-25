"use client";

import {
  Activity,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Bell,
  Carrot,
  CalendarDays,
  Check,
  ChevronRight,
  CookingPot,
  Clock3,
  CreditCard,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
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
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Tag,
  TrendingUp,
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
import { FormEvent, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { BusinessType, Prisma, RecipeMode } from "@prisma/client";
import { calculateOrderTotals, decimal, money as roundMoney } from "@/lib/decimal-math";
import CustomerWorkspace from "./customers/customer-workspace";
import type { AppRole, Feature, PageName } from "@/lib/access";
import AccountsPage from "./control/accounts-page";
import ActivityPage from "./control/activity-page";
import MaterialsPage from "./kitchen/materials-page";
import { quantityText } from "./kitchen/shared";
import RecipesPage from "./kitchen/recipes-page";
import Presence from "./presence";
import { PhotoField, ProductPicture, savePhoto } from "./product-picture";
import ProfitPage from "./profit/profit-page";
import VoiceAliasSettings from "./voice/voice-settings";
import VoiceAssistant, { type VoiceLanguage } from "./voice/voice-assistant";

type Product = {
  id: number;
  sku?: string;
  name: string;
  category: string;
  price: number;
  priceDecimal: string;
  costPrice: number;
  stock: number;
  reorderLevel: number;
  unit: "KG" | "PIECE" | "LITER";
  emoji: string;
  /** Cooked from raw materials: cost and stock come from its recipe. */
  madeToOrder: boolean;
  aliases: string[];
};

type Order = {
  id: string;
  dbId?: string;
  timestamp: string;
  date: string;
  cashierName: string;
  items: { name: string; quantity: number; price: string }[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paidAmount: number;
  customerName: string | null;
  payment: "Cash" | "Card" | "Credit";
  status: "Completed" | "Refunded";
};
type ApiCustomer = {
  id: string;
  name: string;
  archived: boolean;
  balance: string | number;
};

type ApiProduct = {
  id: number;
  sku: string;
  name: string;
  price: string | number;
  costPrice: string | number | null;
  stock: string | number;
  reorderLevel: string | number;
  unit: "KG" | "PIECE" | "LITER";
  image: string | null;
  madeToOrder: boolean;
  category: { name: string };
  aliases: { alias: string }[];
};
type ProductCategory = { id: number; name: string; productCount: number };
type ApiCategory = { id: number; name: string; _count: { products: number } };

type DashboardData = {
  today: { sales: string; expenses: string; costOfGoods: string; netProfit: string; totalOrders: number; products: number; lowStock: number };
  lowMaterials: { id: number; name: string; unit: Product["unit"]; stock: string }[];
  series: { date: string; sales: string; expenses: string }[];
  topProducts: { name: string; units: string; sales: string }[];
  categories: { name: string; sales: string }[];
  period: { sales: string; expenses: string; costOfGoods: string; orderCount: number; allTimeSales: string };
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
  items: { id: number; productId: number; productName?: string; product: { name: string }; quantity: string | number; returnedQuantity: string | number; costPrice: string | number }[];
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
  quantity: string | number;
  reason: string;
  note: string | null;
  user: { name: string } | null;
  createdAt: string;
};
export type ApiOrder = {
  id: string;
  orderNumber: string;
  createdAt: string;
  items: { productName: string; quantity: string | number; unitPrice: string | number }[];
  subtotal: string | number;
  discount: string | number;
  tax: string | number;
  total: string | number;
  paidAmount: string | number;
  user: { name: string } | null;
  customer: { id: string; name: string } | null;
  paymentMethod: "CASH" | "CARD" | "CREDIT";
  status: "COMPLETED" | "REFUNDED";
};

type ApiReport = {
  summary: {
    orders: number;
    grossRevenue: string;
    tax: string;
    estimatedProfit: string;
    waste: string;
    purchases: string;
    expenseTotal: string;
    costOfGoods: string;
    netProfit: string;
    stockValue: string;
  };
  products: { name: string; category: string; unitsSold: string; revenue: string; costOfGoods: string; estimatedProfit: string }[];
  categories: { category: string; unitsSold: string; revenue: string }[];
  salesByDay: Record<string, string>;
  purchases: { invoiceNumber: string; supplier: string; date: string; status: string; total: string; paymentStatus: string }[];
  supplierBalances: { id: number; name: string; balanceOwed: string }[];
  expenses: { id: string; date: string; category: string; amount: string; description: string }[];
  expensesByCategory: { category: string; amount: string }[];
  stockValuation: { id: number; name: string; sku: string; category: string; quantity: string; unitCost: string; value: string }[];
};
type ApiReceivables = {
  customers: { id: string; name: string; phone: string | null; balance: string | number }[];
  totalReceivable: string | number;
  totalAdvance: string | number;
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
type StoreSettings = { businessName: string; address: string | null; phone: string | null; currency: string; taxRate: number; logoUrl: string | null; businessType: BusinessType; recipeMode: RecipeMode };
type SignedInUser = { name: string; role: AppRole; isDemo: boolean; isSuperAdmin: boolean; features: Feature[] };
export type Page = PageName;

const pageRoutes: Record<Page, string> = {
  Dashboard: "/dashboard",
  Sales: "/sales",
  Products: "/products",
  Customers: "/customers",
  Categories: "/categories",
  Orders: "/orders",
  Inventory: "/inventory",
  Purchases: "/purchases",
  Suppliers: "/suppliers",
  Expenses: "/expenses",
  Reports: "/reports",
  Settings: "/settings",
  "Raw materials": "/raw-materials",
  Recipes: "/recipes",
  Profit: "/profit",
  Accounts: "/accounts",
  "Demo users": "/demo-users",
  "Activity log": "/activity",
};

const pageForRoute = Object.fromEntries(
  Object.entries(pageRoutes).map(([page, route]) => [route, page]),
) as Record<string, Page>;

function clearHash() {
  window.location.hash = "";
}

const voicePreferenceEvent = "pos-voice-preference-change";
function subscribeVoicePreferences(onChange: () => void) {
  window.addEventListener(voicePreferenceEvent, onChange);
  return () => window.removeEventListener(voicePreferenceEvent, onChange);
}
function getVoiceLanguagePreference(): VoiceLanguage {
  return window.localStorage.getItem("pos-voice-language") === "ur" ? "ur" : "en";
}
function getSpeakRepliesPreference() {
  return window.localStorage.getItem("pos-speak-voice-replies") === "true";
}
function getAutoSavePreference() {
  return window.localStorage.getItem("pos-voice-auto-save") !== "false";
}
function saveVoicePreference(key: string, value: string) {
  window.localStorage.setItem(key, value);
  window.dispatchEvent(new Event(voicePreferenceEvent));
}
function getDefaultVoiceLanguage(): VoiceLanguage { return "en"; }
function getDefaultSpeakReplies() { return false; }
function getDefaultAutoSave() { return true; }

const rolePages: Record<AppRole, Page[]> = {
  ADMIN: ["Dashboard", "Sales", "Orders", "Products", "Customers", "Categories", "Inventory", "Purchases", "Suppliers", "Expenses", "Reports", "Settings", "Raw materials", "Recipes", "Profit"],
  MANAGER: ["Dashboard", "Sales", "Orders", "Products", "Customers", "Inventory", "Purchases", "Suppliers", "Expenses", "Reports", "Raw materials", "Recipes", "Profit"],
  CASHIER: ["Dashboard", "Sales", "Products", "Customers", "Orders"],
};

/** Pages that come with a more general access right instead of having their own. */
const pageFeature: Partial<Record<Page, Feature>> = { "Raw materials": "Inventory", Recipes: "Products", Profit: "Reports" };
/** A dish is cooked when it is ordered, so the counter never refuses it. */
const sellable = (product: Product) => product.madeToOrder ? Infinity : product.stock;

const initialProducts: Product[] = [];
const initialSuppliers: Supplier[] = [];
const initialCategories: ExpenseCategory[] = [];
const initialExpenses: Expense[] = [];
const initialPurchases: Purchase[] = [];
const initialMovements: StockMovement[] = [];
const fromApiProduct = (product: ApiProduct): Product => ({
  id: product.id,
  sku: product.sku,
  name: product.name,
  category: product.category.name,
  price: Number(product.price),
  priceDecimal: String(product.price),
  costPrice: Number(product.costPrice ?? 0),
  reorderLevel: Number(product.reorderLevel),
  stock: Number(product.stock),
  unit: product.unit,
  emoji: product.image ?? "📦",
  madeToOrder: product.madeToOrder,
  aliases: product.aliases.map((alias) => alias.alias),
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
    quantity: Number(item.quantity),
    costPrice: Number(item.costPrice),
    returnedQuantity: Number(item.returnedQuantity),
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
  quantity: Number(movement.quantity),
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
  cashierName: order.user?.name ?? "Staff",
  items: order.items.map((item) => ({
    name: item.productName,
    quantity: Number(item.quantity),
    price: String(item.unitPrice),
  })),
  subtotal: Number(order.subtotal),
  discount: Number(order.discount),
  tax: Number(order.tax),
  total: Number(order.total),
  paidAmount: Number(order.paidAmount),
  customerName: order.customer?.name ?? null,
  payment: order.paymentMethod === "CASH" ? "Cash" : order.paymentMethod === "CARD" ? "Card" : "Credit",
  status: order.status === "REFUNDED" ? "Refunded" : "Completed",
});

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return body as T;
}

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

function Pagination({ currentPage, pageCount, onChange }: { currentPage: number; pageCount: number; onChange: (page: number) => void }) {
  if (pageCount <= 1) return null;
  return <div className="pagination" aria-label="Pagination">
    <button className="button button-outline" disabled={currentPage <= 1} onClick={() => onChange(currentPage - 1)}>Previous</button>
    <span>Page {currentPage} of {pageCount}</span>
    <button className="button button-outline" disabled={currentPage >= pageCount} onClick={() => onChange(currentPage + 1)}>Next</button>
  </div>;
}

function Modal({ title, children, onClose, wide = false, printable = false }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean; printable?: boolean }) {
  return (
    <div className={`modal-backdrop ${printable ? "modal-backdrop-printable" : ""}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </section>
    </div>
  );
}

function ReceiptDocument({
  order,
  settings,
  money,
}: {
  order: Order;
  settings: StoreSettings;
  money: (amount: number | string | Prisma.Decimal) => string;
}) {
  return (
    <div className="receipt-print-area">
      <article className="receipt-document">
        <header className="receipt-business">
          {settings.logoUrl
            ? <Image src="/logo" alt={settings.businessName} width={160} height={54} unoptimized />
            : <strong>{settings.businessName || "Point of Sale"}</strong>}
          {settings.address && <span>{settings.address}</span>}
          {settings.phone && <span>{settings.phone}</span>}
          <div className="receipt-title">SALES RECEIPT</div>
        </header>

        <dl className="receipt-meta">
          <div><dt>Receipt no.</dt><dd>{order.id}</dd></div>
          <div><dt>Date &amp; time</dt><dd>{new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(order.timestamp))}</dd></div>
          <div><dt>Cashier</dt><dd>{order.cashierName}</dd></div>
          {order.customerName && <div><dt>Customer</dt><dd>{order.customerName}</dd></div>}
        </dl>

        <table className="receipt-table">
          <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead>
          <tbody>
            {order.items.map((item, index) => (
              <tr key={`${item.name}-${index}`}>
                <td>{item.name}</td>
                <td>{item.quantity}</td>
                <td>{money(item.price)}</td>
                <td>{money(roundMoney(decimal(item.price).mul(String(item.quantity))))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="receipt-totals">
          <div><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>
          {order.discount > 0 && <div><dt>Discount</dt><dd>−{money(order.discount)}</dd></div>}
          <div><dt>Tax</dt><dd>{money(order.tax)}</dd></div>
          <div className="receipt-grand-total"><dt>Total</dt><dd>{money(order.total)}</dd></div>
        </dl>

        <div className="receipt-payment">
          <span>{order.status === "Refunded" ? "Order status" : "Payment method"}</span>
          <strong>{order.status === "Refunded" ? "Refunded" : order.payment}</strong>
        </div>
        {order.payment === "Credit" && order.status !== "Refunded" && <>
          <div className="receipt-payment"><span>Paid now</span><strong>{money(order.paidAmount)}</strong></div>
          <div className="receipt-payment">
            <span>{order.total > order.paidAmount ? "Balance due" : "Advance"}</span>
            <strong>{money(decimal(order.total).minus(order.paidAmount).abs())}</strong>
          </div>
        </>}
        <footer className="receipt-thanks">
          <strong>{order.status === "Refunded" ? "Refund recorded" : "Thank you for your purchase"}</strong>
          <span className="receipt-developer">Developed by PixoraSoftTech</span>
        </footer>
      </article>
    </div>
  );
}

export default function PosApp({ initialPage }: { initialPage: Page }) {
  const pathname = usePathname();
  const router = useRouter();
  const page = pageForRoute[pathname] ?? initialPage;
  const [products, setProducts] = useState(initialProducts);
  const [customers, setCustomers] = useState<ApiCustomer[]>([]);
  const [productCategories, setProductCategories] = useState<ProductCategory[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersTotalCount, setOrdersTotalCount] = useState(0);
  const [inventoryMovements, setInventoryMovements] = useState(initialMovements);
  const [suppliers, setSuppliers] = useState(initialSuppliers);
  const [purchases, setPurchases] = useState(initialPurchases);
  const [expenses, setExpenses] = useState(initialExpenses);
  const [expenseCategories, setExpenseCategories] = useState(initialCategories);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>({
    businessName: "",
    address: "",
    phone: "",
    currency: "USD",
    taxRate: 0,
    logoUrl: null,
    businessType: "MART",
    recipeMode: "EXACT",
  });
  const [databaseRole, setDatabaseRole] = useState<AppRole | null>(null);
  const [account, setAccount] = useState<SignedInUser | null>(null);
  const [demoAvailable, setDemoAvailable] = useState(false);
  const [profileName, setProfileName] = useState("");
  const voiceLanguage = useSyncExternalStore(subscribeVoicePreferences, getVoiceLanguagePreference, getDefaultVoiceLanguage);
  const speakVoiceReplies = useSyncExternalStore(subscribeVoicePreferences, getSpeakRepliesPreference, getDefaultSpeakReplies);
  const autoSaveVoice = useSyncExternalStore(subscribeVoicePreferences, getAutoSavePreference, getDefaultAutoSave);
  const setVoiceLanguage = useCallback((language: VoiceLanguage) => {
    saveVoicePreference("pos-voice-language", language);
  }, []);
  const setAutoSaveVoice = useCallback((enabled: boolean) => {
    saveVoicePreference("pos-voice-auto-save", String(enabled));
  }, []);
  const setSpeakVoiceReplies = useCallback((enabled: boolean) => {
    saveVoicePreference("pos-speak-voice-replies", String(enabled));
  }, []);
  const [greeting, setGreeting] = useState("Hello");
  const [todayLabel, setTodayLabel] = useState("TODAY");
  const [todayShortLabel, setTodayShortLabel] = useState("");
  const [totalOrderCount, setTotalOrderCount] = useState(0);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [loginLogoAvailable, setLoginLogoAvailable] = useState(false);
  const [cart, setCart] = useState<{ product: Product; quantity: number }[]>([]);
  const [cartQuantityDraft, setCartQuantityDraft] = useState<Record<number, string>>({});
  const [category, setCategory] = useState("All items");
  const [productSearch, setProductSearch] = useState("");
  const [tableSearch, setTableSearch] = useState("");
  const [purchaseStatusFilter, setPurchaseStatusFilter] = useState("ALL");
  const [orderStatusFilter, setOrderStatusFilter] = useState("ALL");
  const [purchaseSupplierFilter, setPurchaseSupplierFilter] = useState("ALL");
  const [purchaseFrom, setPurchaseFrom] = useState("");
  const [purchaseTo, setPurchaseTo] = useState("");
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState("ALL");
  const [expenseFrom, setExpenseFrom] = useState("");
  const [expenseTo, setExpenseTo] = useState("");
  const [chartPeriod, setChartPeriod] = useState("7 days");
  const [reportPeriod, setReportPeriod] = useState("7 days");
  const [reportKind, setReportKind] = useState("Sales");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [databaseConnected, setDatabaseConnected] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [voiceChanges, setVoiceChanges] = useState(0);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState("");
  const [dashboardError, setDashboardError] = useState("");
  const [processingSale, setProcessingSale] = useState(false);
  const [reportData, setReportData] = useState<ApiReport | null>(null);
  const [receivablesData, setReceivablesData] = useState<ApiReceivables | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [discount, setDiscount] = useState(() => roundMoney(0));
  const [payment, setPayment] = useState<"Card" | "Cash" | "Credit">("Card");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [creditPaidAmount, setCreditPaidAmount] = useState("0.00");
  const [dialog, setDialog] = useState<"product" | "checkout" | "receipt" | "order" | "refund" | "delete-product" | "delete-order" | "adjustment" | "supplier" | "purchase" | "purchase-detail" | "purchase-return" | "expense" | "supplier-payment" | "expense-category" | "confirm-purchase-delete" | "confirm-purchase-cancel" | "confirm-supplier-delete" | "confirm-expense-delete" | "confirm-expense-category-delete" | "category" | "confirm-category-delete" | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [notice, setNotice] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftCategory, setDraftCategory] = useState("");
  const [draftPhoto, setDraftPhoto] = useState("");
  const [draftPrice, setDraftPrice] = useState("");
  const [draftStock, setDraftStock] = useState("");
  const [draftUnit, setDraftUnit] = useState<Product["unit"]>("PIECE");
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
  const [editingCategory, setEditingCategory] = useState<ProductCategory | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryDeleteTarget, setCategoryDeleteTarget] = useState<ProductCategory | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [ordersPage, setOrdersPage] = useState(1);
  const [productsPage, setProductsPage] = useState(1);

  useEffect(() => {
    document.documentElement.lang = voiceLanguage === "ur" ? "ur" : "en";
    document.documentElement.dir = voiceLanguage === "ur" ? "rtl" : "ltr";
  }, [voiceLanguage]);

  const money = (amount: number | string | Prisma.Decimal) => {
    const formatted = roundMoney(typeof amount === "number" ? String(amount) : amount).toFixed(2);
    const negative = formatted.startsWith("-");
    const [integer, fraction] = (negative ? formatted.slice(1) : formatted).split(".");
    const currencySymbol = new Intl.NumberFormat("en-US", { style: "currency", currency: storeSettings.currency })
      .formatToParts(0).find((part) => part.type === "currency")?.value ?? storeSettings.currency;
    return `${negative ? "-" : ""}${currencySymbol}${BigInt(integer).toLocaleString("en-US")}.${fraction}`;
  };
  const categories = useMemo(() => ["All items", ...productCategories.map((item) => item.name)], [productCategories]);
  const cartTotals = calculateOrderTotals(
    cart.map(({ product, quantity }) => ({ unitPrice: product.priceDecimal, quantity: String(quantity) })),
    discount,
    String(storeSettings.taxRate),
  );
  const cartSubtotal = cartTotals.subtotal;
  const tax = cartTotals.tax;
  const cartTotal = cartTotals.total;
  const kitchen = storeSettings.businessType === "KITCHEN";
  const average = kitchen && storeSettings.recipeMode === "AVERAGE";
  const stockedProducts = products.filter((product) => !product.madeToOrder);
  const lowMaterials = kitchen ? dashboardData?.lowMaterials ?? [] : [];
  const lowStock = stockedProducts.filter((product) => product.stock <= product.reorderLevel).length;
  const totalExpenses = dashboardData?.today.expenses ?? "0.00";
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
  const filteredCatalog = products.filter((product) =>
    (category === "All items" || product.category === category) &&
    product.name.toLowerCase().includes(tableSearch.toLowerCase()),
  );
  const filteredOrders = orders.filter((order) => `${order.id} ${order.payment} ${order.status} ${order.items.map((item) => item.name).join(" ")}`.toLowerCase().includes(tableSearch.toLowerCase()));
  const filteredInventoryProducts = stockedProducts.filter((product) => `${product.name} ${product.sku ?? ""} ${product.category}`.toLowerCase().includes(tableSearch.toLowerCase()));
  const inventoryProductsPageCount = Math.max(1, Math.ceil(filteredInventoryProducts.length / 10));
  const inventoryProductsCurrentPage = Math.min(pageNumber, inventoryProductsPageCount);
  const visibleInventoryProducts = filteredInventoryProducts.slice((inventoryProductsCurrentPage - 1) * 10, inventoryProductsCurrentPage * 10);
  const productsPageCount = Math.max(1, Math.ceil(filteredCatalog.length / 10));
  const productsCurrentPage = Math.min(productsPage, productsPageCount);
  const visibleProductsRows = filteredCatalog.slice((productsCurrentPage - 1) * 10, productsCurrentPage * 10);
  const suppliersPageCount = Math.max(1, Math.ceil(suppliers.filter((supplier) => `${supplier.name} ${supplier.email} ${supplier.phone}`.toLowerCase().includes(tableSearch.toLowerCase())).length / 10));
  const purchasesPageCount = Math.max(1, Math.ceil(filteredPurchases.length / 10));
  const purchasesCurrentPage = Math.min(pageNumber, purchasesPageCount);
  const visiblePurchases = filteredPurchases.slice((purchasesCurrentPage - 1) * 10, purchasesCurrentPage * 10);
  const expensesPageCount = Math.max(1, Math.ceil(filteredExpenses.length / 10));
  const expensesCurrentPage = Math.min(pageNumber, expensesPageCount);
  const visibleExpenses = filteredExpenses.slice((expensesCurrentPage - 1) * 10, expensesCurrentPage * 10);
  const movementsPageCount = Math.max(1, Math.ceil(inventoryMovements.length / 10));
  const movementsCurrentPage = Math.min(pageNumber, movementsPageCount);
  const visibleMovements = inventoryMovements.slice((movementsCurrentPage - 1) * 10, movementsCurrentPage * 10);
  const suppliersCurrentPage = Math.min(pageNumber, suppliersPageCount);
  const visibleSuppliers = suppliers.filter((supplier) => `${supplier.name} ${supplier.email} ${supplier.phone}`.toLowerCase().includes(tableSearch.toLowerCase())).slice((suppliersCurrentPage - 1) * 10, suppliersCurrentPage * 10);
  const todaySales = dashboardData?.today.sales ?? "0.00";
  const recentOrderRevenue = dashboardData?.period.allTimeSales ?? "0.00";
  const reportSalesSeries = reportData ? Object.entries(reportData.salesByDay).map(([name, sales]) => ({ name: name.slice(5), sales: decimal(sales).toNumber() })) : [];
  const reportProductRows = reportData?.products ?? [];
  const reportCategoryRows = reportData?.categories ?? [];
  const reportRevenue = reportData?.summary.grossRevenue ?? "0.00";
  const reportOrderCount = reportData?.summary.orders ?? 0;
  const reportProfit = reportData?.summary.estimatedProfit ?? "0.00";
  const dashboardCategorySeries = (dashboardData?.categories ?? []).map((item, index) => ({
    name: item.name,
    value: decimal(dashboardData?.period.sales ?? 0).isZero()
      ? 0
      : decimal(item.sales).div(dashboardData?.period.sales ?? 1).mul(100).toNumber(),
    color: ["#D2FF4C", "#AEB0A8", "#D8D9D3", "#ECEDE8"][index % 4],
  }));
  const salesSeries = (dashboardData?.series ?? []).map((item) => ({
    name: new Date(`${item.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "numeric", day: "numeric" }),
    sales: decimal(item.sales).toNumber(),
    expenses: decimal(item.expenses).toNumber(),
  }));
  const productByName = new Map(products.map((product) => [product.name, product]));
  const categoryRows = productCategories.filter((item) => item.name.toLowerCase().includes(categorySearch.toLowerCase()));
  const categoryPageCount = Math.max(1, Math.ceil(categoryRows.length / 10));
  const categoryCurrentPage = Math.min(pageNumber, categoryPageCount);
  const visibleCategoryRows = categoryRows.slice((categoryCurrentPage - 1) * 10, categoryCurrentPage * 10);

  const displayName = profileName.split(" ")[0] || profileName;
  const profileInitials = profileName.split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase();
  const canOpen = useCallback((target: Page) => {
    if (!account) return true;
    if (target === "Accounts" || target === "Demo users" || target === "Activity log") return account.isSuperAdmin;
    if ((target === "Raw materials" || target === "Recipes") && storeSettings.businessType !== "KITCHEN") return false;
    return rolePages[account.role].includes(target) && (target === "Dashboard" || account.features.includes(pageFeature[target] ?? target as Feature));
  }, [account, storeSettings.businessType]);
  const profileRoleLabel = account?.isSuperAdmin ? "Super admin" : account?.isDemo ? "Demo" : databaseRole ? `${databaseRole[0]}${databaseRole.slice(1).toLowerCase()}` : "Store manager";
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = new Date();
      setGreeting(now.getHours() < 12 ? "Good morning" : now.getHours() < 17 ? "Good afternoon" : "Good evening");
      setTodayLabel(now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase());
      setTodayShortLabel(now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    let active = true;
    fetch("/logo")
      .then(async (response) => {
        const hasLogo = response.headers.get("content-type")?.startsWith("image/") ?? false;
        await response.arrayBuffer();
        if (active) setLoginLogoAvailable(response.ok && hasLogo);
      })
      .catch(() => {
        if (active) setLoginLogoAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (authLoading || workspaceLoading) return;
    if (!databaseConnected) {
      if (pathname !== "/login") router.replace("/login");
      return;
    }
    if (pathname === "/" || pathname === "/login") {
      router.replace(pageRoutes.Dashboard);
      return;
    }
    const routePage = pageForRoute[pathname];
    if (!routePage || !canOpen(routePage)) {
      router.replace(pageRoutes.Dashboard);
    }
  }, [authLoading, workspaceLoading, databaseConnected, canOpen, pathname, router]);
  useEffect(() => {
    let active = true;
    apiRequest<{ enabled: boolean }>("/api/auth/demo")
      .then(({ enabled }) => { if (active) setDemoAvailable(enabled); })
      .catch(() => { if (active) setDemoAvailable(false); });
    return () => { active = false; };
  }, []);
  const addNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3200);
  };

  const printVoiceOrder = (order: ApiOrder, message: string) => {
    setSelectedOrder(fromApiOrder(order));
    setDialog("order");
    addNotice(message);
    // Wait until the receipt and its logo are on screen.
    window.setTimeout(() => window.print(), 400);
  };

  const loadWorkspace = useCallback(async (user: SignedInUser) => {
    const allowed = (feature: Feature) => user.role !== "CASHIER" && user.features.includes(feature);
    setWorkspaceLoading(true);
    setWorkspaceError("");
    setProfileName(user.name);
    setDatabaseRole(user.role);
    setAccount(user);
    try {
      const baseRequests = [
        apiRequest<{ products: ApiProduct[] }>("/api/products"),
        apiRequest<{ customers: ApiCustomer[] }>("/api/customers?limit=100"),
        apiRequest<{ categories: ApiCategory[] }>("/api/categories"),
        apiRequest<{ orders: ApiOrder[]; totalCount: number }>("/api/orders?limit=10&page=1"),
        apiRequest<{ settings: StoreSettings }>("/api/settings"),
      ] as const;
      const [productBody, customerBody, categoryBody, orderBody, settingsBody] = await Promise.all(baseRequests);
      setProducts(productBody.products.map(fromApiProduct));
      setCustomers(customerBody.customers);
      setProductCategories(categoryBody.categories.map((item) => ({
        id: item.id, name: item.name, productCount: item._count.products,
      })));
      setOrders(orderBody.orders.map(fromApiOrder));
      setTotalOrderCount(orderBody.totalCount);
      setOrdersTotalCount(orderBody.totalCount);
      const savedSettings = { ...settingsBody.settings, taxRate: Number(settingsBody.settings.taxRate) };
      setStoreSettings(savedSettings);
      setSettingsDraft(savedSettings);
      setLoginLogoAvailable(Boolean(savedSettings.logoUrl));

      {
        const [inventoryBody, supplierBody, purchaseBody, expenseBody, expenseCategoryBody] = await Promise.all([
          allowed("Inventory") ? apiRequest<{ products: ApiProduct[]; movements: ApiMovement[] }>("/api/inventory") : null,
          allowed("Suppliers") || allowed("Purchases") ? apiRequest<{ suppliers: ApiSupplier[] }>("/api/suppliers") : null,
          allowed("Suppliers") || allowed("Purchases") ? apiRequest<{ purchases: ApiPurchase[] }>("/api/purchases") : null,
          allowed("Expenses") ? apiRequest<{ expenses: ApiExpense[] }>("/api/expenses") : null,
          allowed("Expenses") ? apiRequest<{ categories: ExpenseCategory[] }>("/api/expense-categories") : null,
        ]);
        if (inventoryBody) setProducts(inventoryBody.products.map(fromApiProduct));
        setInventoryMovements(inventoryBody?.movements.map(fromApiMovement) ?? []);
        setSuppliers(supplierBody?.suppliers.map(fromApiSupplier) ?? []);
        setPurchases(purchaseBody?.purchases.map(fromApiPurchase) ?? []);
        setExpenses(expenseBody?.expenses.map(fromApiExpense) ?? []);
        setExpenseCategories(expenseCategoryBody?.categories ?? []);
      }
      setDatabaseConnected(true);
    } catch (error) {
      setDatabaseConnected(false);
      setWorkspaceError(error instanceof Error ? error.message : "Unable to load POS data.");
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!databaseConnected || page !== "Sales") return;
    let active = true;
    apiRequest<{ customers: ApiCustomer[] }>("/api/customers?limit=100")
      .then(({ customers: result }) => {
        if (active) setCustomers(result);
      })
      .catch((error: unknown) => {
        if (active) setWorkspaceError(error instanceof Error ? error.message : "Unable to load customers.");
      });
    return () => { active = false; };
  }, [databaseConnected, page]);

  const loadOrdersPage = useCallback(async () => {
    if (!databaseConnected) return;
    try {
      const query = new URLSearchParams({
        page: String(ordersPage),
        limit: "10",
        search: tableSearch.trim(),
        status: orderStatusFilter,
      });
      const result = await apiRequest<{ orders: ApiOrder[]; totalCount: number }>(`/api/orders?${query}`);
      setOrders(result.orders.map(fromApiOrder));
      setOrdersTotalCount(result.totalCount);
      setWorkspaceError("");
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : "Unable to load orders.");
    }
  }, [databaseConnected, ordersPage, tableSearch, orderStatusFilter]);

  useEffect(() => {
    if (page !== "Orders") return;
    const timer = window.setTimeout(() => void loadOrdersPage(), 0);
    return () => window.clearTimeout(timer);
  }, [page, loadOrdersPage]);

  const loadDashboardData = useCallback(async (period: string) => {
    if (!databaseConnected) return;
    setDashboardLoading(true);
    const now = new Date();
    const todayFrom = new Date(now);
    todayFrom.setHours(0, 0, 0, 0);
    const todayTo = new Date(now);
    const from = new Date(now);
    if (period === "7 days") from.setDate(from.getDate() - 6);
    else if (period === "30 days") from.setDate(from.getDate() - 29);
    else from.setDate(1);
    from.setHours(0, 0, 0, 0);
    const to = new Date(now);
    const query = new URLSearchParams({
      todayFrom: todayFrom.toISOString(),
      todayTo: todayTo.toISOString(),
      from: from.toISOString(),
      to: to.toISOString(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
    try {
      const result = await apiRequest<DashboardData>(`/api/dashboard?${query}`);
      setDashboardData(result);
      setTotalOrderCount(result.today.totalOrders);
      setDashboardError("");
    } catch (error) {
      setDashboardError(error instanceof Error ? error.message : "Unable to load dashboard data.");
    } finally {
      setDashboardLoading(false);
    }
  }, [databaseConnected]);

  useEffect(() => {
    let active = true;
    void apiRequest<{ user: SignedInUser | null }>("/api/auth/session")
      .then(({ user }) => {
        if (!active) return;
        if (user) void loadWorkspace(user);
      })
      .catch((error: unknown) => {
        if (active) setWorkspaceError(error instanceof Error ? error.message : "Unable to verify your session.");
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => { active = false; };
  }, [loadWorkspace]);

  useEffect(() => {
    if (!databaseConnected) return;
    const initialRequest = window.setTimeout(() => void loadDashboardData(chartPeriod), 0);
    const interval = window.setInterval(() => void loadDashboardData(chartPeriod), 15_000);
    return () => {
      window.clearTimeout(initialRequest);
      window.clearInterval(interval);
    };
  }, [databaseConnected, chartPeriod, loadDashboardData]);

  function navigate(nextPage: Page) {
    if (!canOpen(nextPage)) {
      addNotice("Your account does not have access to that page.");
      return;
    }
    // From one opened account back to the list: only the part after "#" changes.
    if (nextPage === page && window.location.hash) clearHash();
    else router.push(pageRoutes[nextPage]);
    setMobileMenu(false);
    if (nextPage === "Reports" && databaseConnected) {
      if (reportKind === "Receivables") void loadReceivablesData();
      else void loadReportData(reportPeriod, reportFrom, reportTo);
    }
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
      const query = new URLSearchParams({
        from: start.toISOString(),
        to: end.toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      });
      setReportData(await apiRequest<ApiReport>(`/api/reports?${query}`));
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "Unable to load sales report.");
    } finally {
      setReportLoading(false);
    }
  }, [databaseConnected]);

  const loadReceivablesData = useCallback(async () => {
    if (!databaseConnected) return;
    setReportLoading(true);
    setReportError("");
    try {
      setReceivablesData(await apiRequest<ApiReceivables>("/api/reports/receivables"));
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "Unable to load receivables report.");
    } finally {
      setReportLoading(false);
    }
  }, [databaseConnected]);

  useEffect(() => {
    if (page === "Reports" && reportKind === "Receivables" && databaseConnected) {
      void loadReceivablesData();
    }
  }, [databaseConnected, loadReceivablesData, page, reportKind]);

  async function connectToDatabase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setConnecting(true);
    setConnectionError("");
    try {
      const { user } = await apiRequest<{ user: SignedInUser }>("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      setWorkspaceLoading(true);
      await loadWorkspace(user);
      setLoginPassword("");
      setShowPassword(false);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "Unable to connect to the database.");
    } finally {
      setConnecting(false);
    }
  }

  async function openDemo(type: BusinessType) {
    setConnecting(true);
    setConnectionError("");
    try {
      const { user } = await apiRequest<{ user: SignedInUser }>("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      });
      setWorkspaceLoading(true);
      await loadWorkspace(user);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "Unable to open the demo.");
    } finally {
      setConnecting(false);
    }
  }

  async function disconnectDatabase() {
    try {
      await apiRequest<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
      setDatabaseConnected(false);
      setProducts([]);
      setProductCategories([]);
      setOrders([]);
      setInventoryMovements([]);
      setSuppliers([]);
      setPurchases([]);
      setExpenses([]);
      setExpenseCategories([]);
      setDatabaseRole(null);
      setAccount(null);
      setProfileName("");
      setSettingsLogo(null);
      setLoginLogoAvailable(false);
      setStoreSettings({ businessName: "", address: "", phone: "", currency: "USD", taxRate: 0, logoUrl: null, businessType: "MART", recipeMode: "EXACT" });
      setSettingsDraft({ businessName: "", address: "", phone: "", currency: "USD", taxRate: 0, logoUrl: null, businessType: "MART", recipeMode: "EXACT" });
      setTotalOrderCount(0);
      setDashboardData(null);
      setReportData(null);
      setWorkspaceError("");
      setDashboardError("");
      setLoginPassword("");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  function startCategoryEdit(category: ProductCategory | null) {
    setEditingCategory(category);
    setCategoryName(category?.name ?? "");
    setFormError("");
    setDialog("category");
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = categoryName.trim();
    if (!name) {
      setFormError("Category name is required.");
      return;
    }
    try {
      await apiRequest(editingCategory ? `/api/categories/${editingCategory.id}` : "/api/categories", {
        method: editingCategory ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const { categories: savedCategories } = await apiRequest<{ categories: ApiCategory[] }>("/api/categories");
      setProductCategories(savedCategories.map((item) => ({ id: item.id, name: item.name, productCount: item._count.products })));
      setDialog(null);
      addNotice(editingCategory ? "Category updated." : "Category added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save category.");
    }
  }

  async function deleteCategory(category: ProductCategory) {
    try {
      await apiRequest(`/api/categories/${category.id}`, { method: "DELETE" });
      const { categories: savedCategories } = await apiRequest<{ categories: ApiCategory[] }>("/api/categories");
      setProductCategories(savedCategories.map((item) => ({ id: item.id, name: item.name, productCount: item._count.products })));
      setCategoryDeleteTarget(null);
      setDialog(null);
      addNotice("Category deleted.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete category.");
    }
  }

  async function deleteProduct(product: Product) {
    try {
      await apiRequest(`/api/products/${product.id}`, { method: "DELETE" });
      setProducts((current) => current.filter((item) => item.id !== product.id));
      setProductCategories((current) => current.map((item) => item.name === product.category ? { ...item, productCount: Math.max(0, item.productCount - 1) } : item));
      setDialog(null);
      addNotice("Product deleted.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete product.");
    }
  }

  async function refundOrder(order: Order) {
    try {
      if (!order.dbId) throw new Error("This order is missing its database id.");
      await apiRequest(`/api/orders/${order.dbId}`, { method: "POST" });
      await loadOrdersPage();
      await refreshInventoryData();
      await loadDashboardData(chartPeriod);
      setSelectedOrder({ ...order, status: "Refunded" });
      setDialog("order");
      addNotice(kitchen ? "Order refunded." : "Order refunded and inventory restored.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to refund order.");
    }
  }

  async function deleteOrder(order: Order) {
    try {
      if (!order.dbId) throw new Error("This order is missing its database id.");
      await apiRequest(`/api/orders/${order.dbId}`, { method: "DELETE" });
      const { totalCount } = await apiRequest<{ orders: ApiOrder[]; totalCount: number }>(`/api/orders?limit=10&page=${ordersPage}`);
      setOrdersTotalCount(totalCount);
      if (ordersPage > 1 && (ordersPage - 1) * 10 >= totalCount) setOrdersPage(ordersPage - 1);
      else await loadOrdersPage();
      await refreshInventoryData();
      await loadDashboardData(chartPeriod);
      setDialog(null);
      addNotice("Order deleted.");
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to delete order.");
    }
  }

  function addToCart(product: Product) {
    if (sellable(product) <= 0) {
      addNotice("This item is out of stock.");
      return;
    }
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing && existing.quantity >= sellable(product)) {
        addNotice("You’ve reached the available stock for this item.");
        return current;
      }
      return existing
        ? current.map((line) => line.product.id === product.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { product, quantity: Math.min(1, sellable(product)) }];
    });
  }

  function setCartQuantity(productId: number, rawQuantity: string) {
    const nextQuantity = Number(rawQuantity);
    const line = cart.find((item) => item.product.id === productId);
    if (!line) return;
    if (!Number.isFinite(nextQuantity) || nextQuantity <= 0 ||
      (line.product.unit === "PIECE" && !Number.isInteger(nextQuantity)) || nextQuantity > sellable(line.product)) {
      setCartQuantityDraft((current) => {
        const next = { ...current };
        delete next[productId];
        return next;
      });
      addNotice(line.product.unit === "PIECE" ? "Enter a whole quantity within available stock." : "Enter a quantity within available stock.");
      return;
    }
    setCart((current) => current.map((item) => item.product.id === productId ? { ...item, quantity: nextQuantity } : item));
    setCartQuantityDraft((current) => {
      const next = { ...current };
      delete next[productId];
      return next;
    });
  }

  function updateCartQuantityDraft(productId: number, value: string) {
    setCartQuantityDraft((current) => ({ ...current, [productId]: value }));
  }

  function updateQuantity(productId: number, change: number) {
    setCart((current) => current.flatMap((line) => {
      if (line.product.id !== productId) return [line];
      const quantity = line.quantity + change;
      if (quantity <= 0) return [];
      if ((line.product.unit === "PIECE" && !Number.isInteger(quantity)) || quantity > sellable(line.product)) {
        addNotice("You’ve reached the available stock for this item.");
        return [line];
      }
      return [{ ...line, quantity }];
    }));
  }

  function startProductEdit(product: Product | null) {
    setEditingProduct(product);
    setDraftName(product?.name ?? "");
    setDraftCategory(product?.category ?? productCategories[0]?.name ?? "");
    setDraftPrice(product ? String(product.price) : "");
    setDraftStock(product ? String(product.stock) : "");
    setDraftUnit(product?.unit ?? "PIECE");
    setDraftPhoto("");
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
    if (!draftName.trim() || !draftCategory.trim() || !Number.isFinite(price) || price <= 0 || !Number.isFinite(costPrice) || costPrice < 0 || !Number.isFinite(stock) || stock < 0 || !Number.isFinite(reorderLevel) || reorderLevel < 0 || (draftUnit === "PIECE" && (!Number.isInteger(stock) || !Number.isInteger(reorderLevel)))) {
      setFormError("Enter a name and category, valid prices, and stock values that match the selected unit.");
      return;
    }
    try {
        const { product: savedProduct } = await apiRequest<{ product: ApiProduct }>(editingProduct ? `/api/products/${editingProduct.id}` : "/api/products", {
          method: editingProduct ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sku: editingProduct?.sku ?? `NS-NEW-${Date.now()}`,
            name: draftName.trim(),
            category: draftCategory,
            price: draftPrice,
            costPrice: draftCostPrice || "0",
            stock: draftStock || "0",
            reorderLevel: draftReorderLevel || "0",
            unit: draftUnit,
            aliases: editingProduct?.aliases ?? [],
            image: editingProduct?.emoji ?? "📦",
          }),
        });
        const saved = fromApiProduct(savedProduct);
        const show = (product: Product) => setProducts((current) => current.some((item) => item.id === product.id)
          ? current.map((item) => item.id === product.id ? product : item)
          : [...current, product]);
        show(saved);
        if (draftPhoto) {
          // If only the photo fails, saving again must change this product and not add a second one.
          setEditingProduct(saved);
          show({ ...saved, emoji: await savePhoto(saved.id, draftPhoto) });
        }
        setDialog(null);
        addNotice(editingProduct ? "Product updated." : "Product added.");
    } catch (error) {
        setFormError(error instanceof Error ? error.message : "Unable to save product.");
    }
  }

  /** After a change to raw materials or recipes, which decide the cost and stock of dishes. */
  async function refreshKitchen() {
    try {
      await refreshInventoryData();
      const { categories: savedCategories } = await apiRequest<{ categories: ApiCategory[] }>("/api/categories");
      setProductCategories(savedCategories.map((item) => ({ id: item.id, name: item.name, productCount: item._count.products })));
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Saved, but the page could not refresh.");
    }
  }

  async function refreshInventoryData() {
    if (!canOpen("Inventory")) {
      const { products: visible } = await apiRequest<{ products: ApiProduct[] }>("/api/products");
      setProducts(visible.map(fromApiProduct));
      return;
    }
    const body = await apiRequest<{ products: ApiProduct[]; movements: ApiMovement[] }>("/api/inventory");
    setProducts(body.products.map(fromApiProduct));
    setInventoryMovements(body.movements.map(fromApiMovement));
  }

  async function refreshAfterVoiceChange() {
    try {
      const [productBody, customerBody, categoryBody, orderBody] = await Promise.all([
        apiRequest<{ products: ApiProduct[] }>("/api/products"),
        apiRequest<{ customers: ApiCustomer[] }>("/api/customers?limit=100"),
        apiRequest<{ categories: ApiCategory[] }>("/api/categories"),
        apiRequest<{ orders: ApiOrder[]; totalCount: number }>(`/api/orders?limit=10&page=${ordersPage}`),
        loadDashboardData(chartPeriod),
      ]);
      setProducts(productBody.products.map(fromApiProduct));
      setCustomers(customerBody.customers);
      setProductCategories(categoryBody.categories.map((item) => ({
        id: item.id, name: item.name, productCount: item._count.products,
      })));
      setOrders(orderBody.orders.map(fromApiOrder));
      setOrdersTotalCount(orderBody.totalCount);
      const { settings } = await apiRequest<{ settings: StoreSettings }>("/api/settings");
      const savedSettings = { ...settings, taxRate: Number(settings.taxRate) };
      setStoreSettings(savedSettings);
      setSettingsDraft(savedSettings);
      // The kitchen and profit pages load their own figures when they open.
      setVoiceChanges((count) => count + 1);
      if (canOpen("Inventory")) await refreshInventoryData();
      if (canOpen("Purchases") || canOpen("Suppliers")) await refreshPurchasingData();
      if (page === "Reports" && reportKind !== "Receivables") void loadReportData(reportPeriod, reportFrom, reportTo);
      if (canOpen("Expenses")) {
        const [expenseBody, expenseCategoryBody] = await Promise.all([
          apiRequest<{ expenses: ApiExpense[] }>("/api/expenses"),
          apiRequest<{ categories: ExpenseCategory[] }>("/api/expense-categories"),
        ]);
        setExpenses(expenseBody.expenses.map(fromApiExpense));
        setExpenseCategories(expenseCategoryBody.categories);
      }
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Saved, but the page could not refresh.");
    }
  }

  async function refreshPurchasingData() {
    const [purchaseBody, supplierBody] = await Promise.all([
      apiRequest<{ purchases: ApiPurchase[] }>("/api/purchases"),
      apiRequest<{ suppliers: ApiSupplier[] }>("/api/suppliers"),
    ]);
    setPurchases(purchaseBody.purchases.map(fromApiPurchase));
    setSuppliers(supplierBody.suppliers.map(fromApiSupplier));
  }

  async function saveAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const productId = Number(draftProductId);
    const quantity = Number(draftQuantity);
    const product = products.find((item) => item.id === productId);
    if (!product || !Number.isFinite(quantity) || quantity <= 0 || (product.unit === "PIECE" && !Number.isInteger(quantity))) {
      setFormError("Choose a product and enter a positive quantity that matches its unit.");
      return;
    }
    if (draftDirection === "REMOVE" && quantity > product.stock) {
      setFormError("You cannot remove more units than are currently in stock.");
      return;
    }
    try {
      {
        await apiRequest("/api/inventory/adjustments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ productId, direction: draftDirection, quantity: draftQuantity, reason: draftReason, note: draftNote }),
        });
        await refreshInventoryData();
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
      {
        await apiRequest(editingSupplier ? `/api/suppliers/${editingSupplier.id}` : "/api/suppliers", {
          method: editingSupplier ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        await refreshPurchasingData();
      }
      setDialog(null);
      addNotice(editingSupplier ? "Supplier updated." : "Supplier added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save supplier.");
    }
  }

  async function deleteSupplier(supplier: Supplier) {
    try {
      await apiRequest(`/api/suppliers/${supplier.id}`, { method: "DELETE" });
      await refreshPurchasingData();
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
    if (!draftPurchaseSupplier || !draftPurchaseInvoice.trim() || items.some((item) => {
      const product = products.find((candidate) => candidate.id === item.productId);
      return !Number.isInteger(item.productId) || item.productId <= 0 || !Number.isFinite(item.quantity) || item.quantity <= 0 ||
        (product?.unit === "PIECE" && !Number.isInteger(item.quantity)) || !Number.isFinite(item.costPrice) || item.costPrice <= 0;
    })) {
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
      items: purchaseLines.map((line) => ({ productId: Number(line.productId), quantity: line.quantity, costPrice: line.costPrice })),
      amountPaid: draftPurchasePayment,
      ...(amountPaid > 0 ? { paymentMethod: draftPurchaseMethod } : {}),
    };
    try {
      {
        await apiRequest(editingPurchase ? `/api/purchases/${editingPurchase.id}` : "/api/purchases", {
          method: editingPurchase ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        await refreshPurchasingData();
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
      const method = action === "delete" ? "DELETE" : "POST";
      const path = action === "delete" ? `/api/purchases/${purchase.id}` : `/api/purchases/${purchase.id}/${action}`;
      await apiRequest(path, { method });
      if (action === "receive") await refreshInventoryData();
      await refreshPurchasingData();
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
      quantity: purchaseReturnQuantities[item.id] ?? "0",
    })).filter((item) => Number(item.quantity) > 0);
    if (!items.length) {
      setFormError("Enter a return quantity for at least one product.");
      return;
    }
    try {
      {
        await apiRequest(`/api/purchases/${purchase.id}/return`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items }),
        });
        await Promise.all([refreshInventoryData(), refreshPurchasingData()]);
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
      {
        await apiRequest(editingExpense ? `/api/expenses/${editingExpense.id}` : "/api/expenses", {
          method: editingExpense ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const refreshedBody = await apiRequest<{ expenses: ApiExpense[] }>("/api/expenses");
        setExpenses(refreshedBody.expenses.map(fromApiExpense));
      }
      setDialog(null);
      addNotice(editingExpense ? "Expense updated." : "Expense added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save expense.");
    }
  }

  async function deleteExpense(expense: Expense) {
    try {
      await apiRequest(`/api/expenses/${expense.id}`, { method: "DELETE" });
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
      {
        await apiRequest(editingExpenseCategory ? `/api/expense-categories/${editingExpenseCategory.id}` : "/api/expense-categories", {
          method: editingExpenseCategory ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: expenseCategoryName.trim() }),
        });
        const refreshedBody = await apiRequest<{ categories: ExpenseCategory[] }>("/api/expense-categories");
        setExpenseCategories(refreshedBody.categories as ExpenseCategory[]);
      }
      setDialog(null);
      addNotice(editingExpenseCategory ? "Expense category updated." : "Expense category added.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Unable to save category.");
    }
  }

  async function deleteExpenseCategory(category: ExpenseCategory) {
    try {
      await apiRequest(`/api/expense-categories/${category.id}`, { method: "DELETE" });
      const { categories } = await apiRequest<{ categories: ExpenseCategory[] }>("/api/expense-categories");
      setExpenseCategories(categories);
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
      {
        await apiRequest(`/api/suppliers/${selectedSupplier.id}/payments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount,
            method: paymentMethod,
            ...(paymentPurchaseId ? { purchaseId: paymentPurchaseId } : {}),
          }),
        });
        await refreshPurchasingData();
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
      {
        const body = await apiRequest<{ settings: StoreSettings }>("/api/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const saved = { ...body.settings, taxRate: Number(body.settings.taxRate) } as StoreSettings;
        setStoreSettings(saved);
        setSettingsDraft(saved);
        setLoginLogoAvailable(Boolean(saved.logoUrl));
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
    try {
      const { order: savedOrder } = await apiRequest<{ order: ApiOrder }>("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMethod: payment === "Credit" ? "CREDIT" : payment.toUpperCase(),
          discount: discount.toFixed(2),
          ...(payment === "Credit" ? {
            customerId: selectedCustomerId,
            paidAmount: creditPaidAmount,
          } : {}),
          items: cart.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        }),
      });
      const order = fromApiOrder(savedOrder);
      setSelectedOrder(order);
      setCart([]);
      setDiscount(roundMoney(0));
      setSelectedCustomerId("");
      setCreditPaidAmount("0.00");
      setDialog("receipt");
      const [orderBody, productBody] = await Promise.all([
        apiRequest<{ orders: ApiOrder[]; totalCount: number }>(`/api/orders?limit=10&page=${ordersPage}`),
        apiRequest<{ products: ApiProduct[] }>("/api/products"),
        loadDashboardData(chartPeriod),
        ...(databaseRole === "CASHIER" ? [] : [refreshInventoryData()]),
      ]);
      setOrders(orderBody.orders.map(fromApiOrder));
      setProducts(productBody.products.map(fromApiProduct));
      setTotalOrderCount(orderBody.totalCount);
      setOrdersTotalCount(orderBody.totalCount);
    } catch (error) {
      addNotice(error instanceof Error ? error.message : "Unable to complete sale.");
    } finally {
      setProcessingSale(false);
    }
  }

  function exportCsv() {
    const rows = [["Order", "Date", "Items", "Total", "Payment", "Status"], ...filteredOrders.map((order) => [
      order.id, order.date, order.items.map((item) => `${item.quantity}x ${item.name}`).join("; "), order.total.toFixed(2), order.payment, order.status,
    ])];
    const csv = rows.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "orders.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportReportCsv() {
    const rows: string[][] = reportKind === "Sales"
      ? [["Product", "Category", "Units sold", "Revenue", "Estimated profit"], ...reportProductRows.map((product) => [
        product.name, product.category, product.unitsSold, product.revenue, product.estimatedProfit,
      ])]
      : reportKind === "Purchases"
        ? [["Invoice", "Supplier", "Date", "Status", "Payment status", "Total"], ...(reportData?.purchases ?? []).map((purchase) => [
          purchase.invoiceNumber, purchase.supplier, String(purchase.date), purchase.status, purchase.paymentStatus, String(purchase.total),
        ])]
        : reportKind === "Receivables"
          ? [["Customer", "Phone", "Balance"], ...(receivablesData?.customers ?? []).map((customer) => [
            customer.name, customer.phone ?? "", String(customer.balance),
          ])]
        : reportKind === "Supplier balances"
          ? [["Supplier", "Balance owed"], ...(reportData?.supplierBalances ?? []).map((supplier) => [supplier.name, String(supplier.balanceOwed)])]
          : reportKind === "Expenses"
            ? [["Date", "Category", "Description", "Amount"], ...(reportData?.expenses ?? []).map((expense) => [
              expense.date, expense.category, expense.description, String(expense.amount),
            ])]
            : reportKind === "Stock valuation"
              ? [["Product", "SKU", "Category", "Quantity", "Unit cost", "Stock value"], ...(reportData?.stockValuation ?? []).map((product) => [
                product.name, product.sku, product.category, String(product.quantity), String(product.unitCost), String(product.value),
              ])]
              : [["Metric", "Amount"], ["Revenue", String(reportRevenue)], ["Tax", String(reportData?.summary.tax ?? 0)], ["Cost of goods", String(reportData?.summary.costOfGoods ?? 0)], ["Wasted or lost", String(reportData?.summary.waste ?? 0)], ["Expenses", String(reportData?.summary.expenseTotal ?? 0)], ["Net profit", String(reportData?.summary.netProfit ?? 0)]];
    const csv = rows.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reportKind.toLowerCase().replaceAll(" ", "-")}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const allNavItems: { name: Page; icon: typeof LayoutDashboard; section: string }[] = [
    { name: "Dashboard", icon: LayoutDashboard, section: "OVERVIEW" },
    { name: "Accounts", icon: ShieldCheck, section: "SUPER ADMIN" },
    { name: "Demo users", icon: Users, section: "SUPER ADMIN" },
    { name: "Activity log", icon: Activity, section: "SUPER ADMIN" },
    { name: "Sales", icon: ShoppingBag, section: "WORKSPACE" },
    { name: "Orders", icon: FileText, section: "WORKSPACE" },
    { name: "Products", icon: Package, section: "WORKSPACE" },
    { name: "Recipes", icon: CookingPot, section: "WORKSPACE" },
    { name: "Raw materials", icon: Carrot, section: "WORKSPACE" },
    { name: "Customers", icon: Users, section: "WORKSPACE" },
    { name: "Categories", icon: Tag, section: "WORKSPACE" },
    { name: "Inventory", icon: Activity, section: "WORKSPACE" },
    { name: "Purchases", icon: ShoppingCart, section: "WORKSPACE" },
    { name: "Suppliers", icon: Users, section: "WORKSPACE" },
    { name: "Expenses", icon: Wallet, section: "WORKSPACE" },
    { name: "Profit", icon: TrendingUp, section: "MANAGE" },
    { name: "Reports", icon: BarChart3, section: "MANAGE" },
    { name: "Settings", icon: Settings, section: "MANAGE" },
  ];
  const navItems = allNavItems.filter((item) => canOpen(item.name));

  function renderNavigation(mobile = false) {
    const mobilePages: Record<AppRole, Page[]> = {
      ADMIN: ["Dashboard", "Sales", kitchen ? "Raw materials" : "Products", kitchen ? "Recipes" : "Reports", "Profit"],
      MANAGER: ["Dashboard", "Sales", kitchen ? "Raw materials" : "Products", "Profit", "Expenses"],
      CASHIER: ["Dashboard", "Sales", "Products", "Customers", "Orders"],
    };
    const shown = mobile
      ? mobilePages[databaseRole ?? "ADMIN"].map((name) => allNavItems.find((item) => item.name === name)).filter((item): item is typeof allNavItems[number] => Boolean(item && canOpen(item.name)))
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
        <td><span className="payment-chip">{order.payment === "Cash" ? <Banknote size={14} /> : order.payment === "Card" ? <CreditCard size={14} /> : <Wallet size={14} />}{order.payment}</span></td>
        <td className="amount-cell">{money(order.total)}</td>
        <td><span className={`status-pill ${order.status === "Refunded" ? "status-muted" : ""}`}><span />{order.status}</span></td>
        <td><button className="icon-button tiny" aria-label={`View ${order.id}`} onClick={() => { setSelectedOrder(order); setDialog("order"); }}><Ellipsis size={17} /></button></td>
      </tr>)}</tbody>
    </table>{rows.length === 0 && <div className="empty-state"><ShoppingBag size={24} /><strong>No orders found</strong><span>Try a different search or make a sale.</span></div>}</div>;
  }

  if (authLoading || workspaceLoading) {
    return (
      <main className="auth-screen">
        <div className="auth-loading-card">
          <div className="auth-loading-ring"><span /><span /><span /></div>
          <h1>Loading workspace</h1>
          <p>Verifying your session…</p>
        </div>
      </main>
    );
  }

  if (!databaseConnected) {
    return (
      <main className="auth-screen">
        <div className="auth-layout">
          <aside className="auth-panel">
            <div className="auth-panel-content">
              <div className="auth-panel-logo">
                <ShoppingBag size={28} strokeWidth={2} />
              </div>
              <h2 className="auth-panel-title">Your business,<br />beautifully managed.</h2>
              <p className="auth-panel-subtitle">Sales, inventory, expenses, and reports — all in one workspace built for speed.</p>
              <ul className="auth-feature-list">
                <li><span className="auth-feature-dot" /><span>Real-time sales &amp; inventory</span></li>
                <li><span className="auth-feature-dot" /><span>Smart expense tracking</span></li>
                <li><span className="auth-feature-dot" /><span>Detailed profit reports</span></li>
                <li><span className="auth-feature-dot" /><span>Multi-role staff access</span></li>
              </ul>
            </div>
            <div className="auth-panel-footer">
              <span>Powered by PixoraSoftTech</span>
            </div>
          </aside>

          <div className="auth-form-side">
            <form className="auth-card" onSubmit={connectToDatabase}>
              <div className="auth-brand">
                {storeSettings.logoUrl || loginLogoAvailable
                  ? <Image src="/logo" alt={storeSettings.businessName || "Business logo"} width={160} height={44} unoptimized />
                  : <div className="auth-brand-mark"><ShoppingBag size={22} strokeWidth={2} /><strong>{storeSettings.businessName || "Point of Sale"}</strong></div>}
              </div>

              <div className="auth-heading">
                <span className="auth-badge">SECURE SIGN IN</span>
                <h1>Welcome back</h1>
                <p>Sign in with your staff account to continue.</p>
              </div>

              <div className="auth-fields">
                <div className="auth-field-group">
                  <label className="auth-label" htmlFor="auth-email">Email address</label>
                  <input
                    id="auth-email"
                    className="auth-input"
                    type="email"
                    autoComplete="username"
                    placeholder="you@company.com"
                    required
                    value={loginEmail}
                    onChange={(event) => setLoginEmail(event.target.value)}
                  />
                </div>

                <div className="auth-field-group">
                  <label className="auth-label" htmlFor="auth-password">Password</label>
                  <div className="auth-password-wrap">
                    <input
                      id="auth-password"
                      className="auth-input auth-input-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="••••••••"
                      required
                      value={loginPassword}
                      onChange={(event) => setLoginPassword(event.target.value)}
                    />
                    <button
                      type="button"
                      className="auth-eye-btn"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>

              {(connectionError || workspaceError) && (
                <div className="auth-error" role="alert">
                  <ShieldCheck size={14} />
                  <span>{connectionError || workspaceError}</span>
                </div>
              )}

              <button className="auth-submit-btn" disabled={connecting}>
                {connecting ? <><span className="auth-btn-spinner" />Signing in…</> : "Sign in"}
              </button>

              {demoAvailable && (
                <div className="auth-demo">
                  <div className="auth-demo-divider"><span>or try a demo</span></div>
                  <div className="demo-choices">
                    <button type="button" className="auth-demo-btn" disabled={connecting} onClick={() => void openDemo("MART")}>
                      <ShoppingBag size={14} />Mart demo
                    </button>
                    <button type="button" className="auth-demo-btn" disabled={connecting} onClick={() => void openDemo("KITCHEN")}>
                      <CookingPot size={14} />Kitchen demo
                    </button>
                  </div>
                  <small>No account needed — your own private demo shop.</small>
                </div>
              )}
            </form>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className={`app-shell ${dialog === "receipt" || dialog === "order" ? "app-shell-with-receipt" : ""}`}>
      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <button className="brand-lockup" onClick={() => navigate("Dashboard")} aria-label={`${storeSettings.businessName || "POS"} home`}>
          {storeSettings.logoUrl
            ? <Image className="sidebar-logo" src="/logo" alt={storeSettings.businessName || "Business logo"} width={190} height={42} unoptimized />
            : <><span className="brand-mark" aria-hidden="true"><ShoppingBag size={17} strokeWidth={2} /></span><span className="brand-name">{storeSettings.businessName || "Point of Sale"}</span></>}
        </button>
        <nav className="sidebar-nav">{renderNavigation()}</nav>
        <div className="sidebar-bottom">
          <div className="profile-row"><Avatar initials={profileInitials} /><span className="profile-copy"><strong>{profileName}</strong><small>{profileRoleLabel}</small></span></div>
        </div>
      </aside>
      {mobileMenu && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-toggle" onClick={() => setMobileMenu(true)} aria-label="Open navigation"><Menu size={20} /></button><div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{page}</strong></div></div>
          <div className="topbar-right"><span className="store-open"><span />Signed in</span><span className="topbar-divider" /><button className="date-button"><CalendarDays size={15} /><span>{todayShortLabel || "Today"}</span></button><button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button><Avatar small initials={profileInitials} /><button className="icon-button" onClick={() => void disconnectDatabase()} aria-label="Sign out"><LogOut size={17} /></button></div>
        </header>
        <div className="page-content">
          {workspaceError && <p className="report-error" role="alert">{workspaceError}</p>}
          {page === "Dashboard" && <div className="dashboard-page">
            <SectionTitle eyebrow={todayLabel} title={`${greeting}, ${displayName}`} action={databaseRole === "CASHIER" ? undefined : <button className="button button-outline" onClick={() => navigate("Reports")}><Download size={15} />Export report</button>} />
            <div className="stats-grid">
              <button className="stat-card stat-card-primary" onClick={() => navigate("Orders")}><span className="stat-heading"><span>Today’s sales</span><span className="stat-icon dark-stat-icon"><Wallet size={17} /></span></span><span className="stat-value">{money(todaySales)}</span><span className="stat-note">Completed sales less refunds</span></button>
              <button className="stat-card" onClick={() => navigate("Expenses")} disabled={databaseRole === "CASHIER"}><span className="stat-heading"><span>Today’s expenses</span><span className="stat-icon"><Wallet size={17} /></span></span><span className="stat-value">{money(totalExpenses)}</span><span className="stat-note">Recorded today</span></button>
              <button className="stat-card" onClick={() => navigate("Reports")} disabled={databaseRole === "CASHIER"}><span className="stat-heading"><span>Net profit today</span><span className="stat-icon"><BarChart3 size={17} /></span></span><span className="stat-value">{money(dashboardData?.today.netProfit ?? 0)}</span><span className="stat-note">After tax, costs, waste and expenses</span></button>
              <button className="stat-card" onClick={() => navigate("Orders")}><span className="stat-heading"><span>Total orders</span><span className="stat-icon"><ShoppingCart size={17} /></span></span><span className="stat-value">{dashboardData?.today.totalOrders ?? 0}</span><span className="stat-note">All recorded orders</span></button>
              <button className="stat-card" onClick={() => navigate("Products")}><span className="stat-heading"><span>Total products</span><span className="stat-icon"><Package size={17} /></span></span><span className="stat-value">{dashboardData?.today.products ?? products.length}</span><span className="stat-note">Active products</span></button>
              <button className="stat-card" onClick={() => navigate(databaseRole === "CASHIER" ? "Products" : "Inventory")}><span className="stat-heading"><span>Low stock</span><span className="stat-icon"><Activity size={17} /></span></span><span className="stat-value">{dashboardData?.today.lowStock ?? lowStock}<span className="stat-unit"> items</span></span><span className="stat-note">At or below reorder level</span></button>
            </div>
            {dashboardLoading && <div className="loading-banner"><span />Refreshing live dashboard data…</div>}

            <div className="dashboard-charts">
              <section className="panel sales-chart-panel">
                <div className="panel-heading"><div><p className="eyebrow">YOUR PERFORMANCE</p><h2>Sales & expenses</h2></div><div className="panel-actions"><span className="chart-legend"><i />Sales</span><span className="chart-legend chart-legend-muted"><i />Expenses</span><select className="select-small" value={chartPeriod} onChange={(event) => setChartPeriod(event.target.value)} aria-label="Sales chart period"><option>7 days</option><option>30 days</option><option>This month</option></select></div></div>
                <div className="chart-total"><strong>{money(dashboardData?.period.sales ?? 0)}</strong><small>Sales in selected period</small></div>
                {dashboardError && <p className="report-error" role="alert">{dashboardError}</p>}
                {salesSeries.length ? <div className="line-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={salesSeries} margin={{ top: 10, right: 12, left: -20, bottom: 0 }}><CartesianGrid vertical={false} stroke="#f0f1ec" strokeDasharray="3 6" /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#a0a299", fontSize: 10 }} dy={12} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#a0a299", fontSize: 10 }} tickFormatter={(value: number) => money(value)} /><Tooltip formatter={(value, name) => [money(Number(value)), name === "expenses" ? "Expenses" : "Sales"]} contentStyle={{ border: "1px solid #e8e9e3", borderRadius: 10, fontSize: 11, boxShadow: "0 4px 16px rgba(20,21,17,.10)" }} /><Line type="monotone" dataKey="sales" stroke="#D2FF4C" strokeWidth={3} dot={false} activeDot={{ r: 5, fill: "#D2FF4C", stroke: "#171815", strokeWidth: 2 }} /><Line type="monotone" dataKey="expenses" stroke="#8B8D84" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: "#8B8D84" }} /></LineChart></ResponsiveContainer></div> : <div className="empty-state"><BarChart3 size={22} /><strong>No sales or expenses in this period</strong><span>Activity will appear here when recorded.</span></div>}
              </section>
              <section className="panel category-panel">
                <div className="panel-heading"><div><p className="eyebrow">AT A GLANCE</p><h2>Sales by category</h2></div><button className="icon-button tiny" aria-label="Category chart options"><Ellipsis size={18} /></button></div>
                {dashboardCategorySeries.length ? <><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={dashboardCategorySeries} dataKey="value" nameKey="name" innerRadius={45} outerRadius={62} paddingAngle={3} stroke="none" startAngle={90} endAngle={-270}>{dashboardCategorySeries.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie><Tooltip formatter={(value) => [`${Number(value).toFixed(1)}%`, "Sales mix"]} contentStyle={{ border: "1px solid #e8e9e3", borderRadius: 10, fontSize: 11, boxShadow: "0 4px 16px rgba(20,21,17,.10)" }} /></PieChart></ResponsiveContainer><div className="donut-center"><strong>{dashboardCategorySeries.length}</strong><span>categories</span></div></div>
                <div className="category-legend">{dashboardCategorySeries.map((item) => <div key={item.name} className="category-legend-row"><span className="category-legend-dot" style={{ background: item.color }} /><span className="category-legend-name">{item.name}</span><div className="category-legend-bar-wrap"><div className="category-legend-bar" style={{ width: `${Math.min(100, item.value)}%`, background: item.color }} /></div><span className="category-legend-pct">{item.value.toFixed(1)}%</span></div>)}</div></> : <div className="empty-state"><BarChart3 size={22} /><strong>No category sales</strong><span>Completed sales will be shown here.</span></div>}
              </section>
            </div>

            <div className="dashboard-bottom">
              <section className="panel top-products-panel"><div className="panel-heading"><div><p className="eyebrow">FAN FAVORITES</p><h2>Top-selling products</h2></div><button className="text-link" onClick={() => navigate("Products")}>View all <ArrowUpRight size={14} /></button></div>
                <div className="top-product-list">{(dashboardData?.topProducts ?? []).map((item, index) => { const product = productByName.get(item.name); return <div className="top-product" key={item.name}><span className={`product-thumb thumb-${index % 4}`}><ProductPicture image={product?.emoji ?? "📦"} /></span><span className="top-product-name"><strong>{item.name}</strong><small>{product?.category ?? ""}</small></span><div className="product-sales"><strong>{item.units} sold</strong><small>{money(item.sales)}</small></div><span className="product-rank">{String(index + 1).padStart(2, "0")}</span></div>; })}{!dashboardData?.topProducts.length && <div className="empty-state"><Package size={22} /><strong>No product sales</strong><span>Product rankings appear after a sale.</span></div>}</div>
              </section>
              <section className="panel recent-orders-panel"><div className="panel-heading"><div><p className="eyebrow">JUST CAME IN</p><h2>Recent orders</h2></div><button className="text-link" onClick={() => navigate("Orders")}>View all <ArrowUpRight size={14} /></button></div>
                <div className="recent-order-list">{orders.slice(0, 4).map((order) => <button className="recent-order" key={order.id} onClick={() => { setSelectedOrder(order); setDialog("order"); }}><span className="recent-order-icon"><ShoppingBag size={15} /></span><span className="recent-order-copy"><strong>{order.id}</strong><small>{order.date}</small></span><strong className="recent-order-total">{money(order.total)}</strong><ChevronRight size={15} className="recent-chevron" /></button>)}{orders.length === 0 && <div className="empty-state"><ShoppingBag size={22} /><strong>No orders yet</strong><span>New orders will appear here.</span></div>}</div>
              </section>
            </div>
            <div className={`dashboard-operations-row ${databaseRole === "CASHIER" ? "dashboard-operations-single" : ""}`}>
              <section className="panel dashboard-alert-panel"><div className="panel-heading"><div><p className="eyebrow">REPLENISHMENT</p><h2>Low-stock alerts</h2></div><button className="text-link" onClick={() => navigate(databaseRole === "CASHIER" ? "Products" : "Inventory")}>Review stock <ArrowUpRight size={14} /></button></div>
                <div className="dashboard-alert-list">{lowMaterials.slice(0, 5).map((material) => <div className="dashboard-alert-item" key={`material-${material.id}`}><span className="product-thumb"><Carrot size={17} /></span><span><strong>{material.name}</strong><small>Raw material</small></span><b className={Number(material.stock) <= 0 ? "stock-zero" : "stock-low"}>{Number(material.stock) <= 0 ? "Finished" : `${quantityText(material.stock, material.unit)} left`}</b></div>)}{stockedProducts.filter((product) => product.stock <= product.reorderLevel).slice(0, 5).map((product) => <div className="dashboard-alert-item" key={product.id}><span className="product-thumb"><ProductPicture image={product.emoji} /></span><span><strong>{product.name}</strong><small>Reorder at {product.reorderLevel} units</small></span><b className={product.stock === 0 ? "stock-zero" : "stock-low"}>{product.stock === 0 ? "Out" : `${product.stock} left`}</b></div>)}{lowStock + lowMaterials.length === 0 && <div className="dashboard-empty-line">All products are above their reorder levels.</div>}</div>
              </section>
              {databaseRole !== "CASHIER" && <section className="panel dashboard-expense-panel"><div className="panel-heading"><div><p className="eyebrow">OPERATING COSTS</p><h2>Expenses in period</h2></div><button className="text-link" onClick={() => navigate("Expenses")}>View expenses <ArrowUpRight size={14} /></button></div><div className="dashboard-expense-total">{money(dashboardData?.period.expenses ?? 0)}</div><span className="dashboard-expense-caption">{chartPeriod}</span></section>}
            </div>
          </div>}

          {page === "Sales" && <div className="sales-page">
            <SectionTitle eyebrow="POINT OF SALE" title="Make a sale" action={<span className="register-status"><span />Register is ready</span>} />
            <div className="pos-layout"><section className="pos-catalog">
              <div className="pos-search-row"><label className="search-field"><Search size={17} /><input placeholder="Search products..." value={productSearch} onChange={(event) => setProductSearch(event.target.value)} /><kbd>⌘ K</kbd></label><button className="button button-outline"><SlidersHorizontal size={15} />Filter</button></div>
              <div className="category-tabs">{categories.map((item) => <button className={category === item ? "category-tab active" : "category-tab"} key={item} onClick={() => setCategory(item)}>{item}</button>)}</div>
              <div className="pos-product-grid">{visibleProducts.map((product, index) => <button className={`pos-product ${sellable(product) === 0 ? "pos-product-disabled" : ""}`} key={product.id} onClick={() => addToCart(product)} disabled={sellable(product) === 0}><span className={`pos-product-image thumb-${index % 4}`}><ProductPicture image={product.emoji} /><span className="add-product-icon"><Plus size={15} /></span></span><span className="pos-product-info"><strong>{product.name}</strong><small>{product.category} <span>·</span> {product.madeToOrder ? product.stock > 0 ? `can make ${product.stock}` : "materials low" : `${product.stock} in stock`}</small><b>{money(product.price)}</b></span></button>)}</div>
              {visibleProducts.length === 0 && <div className="empty-state"><Search size={24} /><strong>No products match</strong><span>Try a different name or category.</span></div>}
            </section>
            <aside className="cart-panel"><div className="cart-heading"><div><p className="eyebrow">CURRENT SALE</p><h2>Order details</h2></div><span className="cart-count">{cart.reduce((sum, item) => sum + item.quantity, 0)} items</span></div><label className="customer-select"><span className="customer-avatar"><Users size={15} /></span><span><strong>Customer</strong><small>Required for credit sales</small></span><select aria-label="Select customer for sale" value={selectedCustomerId} onChange={(event) => setSelectedCustomerId(event.target.value)}><option value="">Walk-in</option>{customers.filter((customer) => !customer.archived).map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>
              <div className="cart-items">{cart.map(({ product, quantity }) => <div className="cart-item" key={product.id}><span className="cart-item-image"><ProductPicture image={product.emoji} /></span><div className="cart-item-copy"><strong>{product.name}</strong><small>{money(product.price)} / {product.unit.toLowerCase()}</small><div className="quantity-control"><button aria-label={`Decrease ${product.name}`} onClick={() => updateQuantity(product.id, product.unit === "PIECE" ? -1 : -0.1)}><Minus size={12} /></button><input aria-label={`${product.name} quantity`} type="number" min={product.unit === "PIECE" ? "1" : "0.001"} step={product.unit === "PIECE" ? "1" : "0.001"} max={product.madeToOrder ? undefined : product.stock} value={cartQuantityDraft[product.id] ?? quantity} onChange={(event) => updateCartQuantityDraft(product.id, event.target.value)} onBlur={(event) => setCartQuantity(product.id, event.target.value)} /><button aria-label={`Increase ${product.name}`} onClick={() => updateQuantity(product.id, product.unit === "PIECE" ? 1 : 0.1)}><Plus size={12} /></button></div></div><div className="cart-item-total"><strong>{money(roundMoney(decimal(product.priceDecimal).mul(String(quantity))))}</strong><button className="remove-item" onClick={() => setCart((current) => current.filter((line) => line.product.id !== product.id))}>Remove</button></div></div>)}
                {cart.length === 0 && <div className="cart-empty"><span><ShoppingCart size={21} /></span><strong>Your cart is waiting</strong><p>Add a product to get started with this sale.</p></div>}
              </div>
              <button className="discount-button" onClick={() => setDiscount(discount.gt(0) ? roundMoney(0) : roundMoney(cartSubtotal.times("0.1")))}><Tag size={15} />{discount.gt(0) ? "Remove 10% discount" : "Add a 10% discount"}<Plus size={14} /></button>
              <div className="cart-summary"><div><span>Subtotal</span><strong>{money(cartSubtotal)}</strong></div><div><span>Discount</span><strong>{discount.gt(0) ? `−${money(discount)}` : "—"}</strong></div><div><span>Tax <small>({storeSettings.taxRate}%)</small></span><strong>{money(tax)}</strong></div><div className="cart-grand-total"><span>Total due</span><strong>{money(cartTotal)}</strong></div></div>
              <button className="button button-accent checkout-button" disabled={cart.length === 0 || processingSale} onClick={() => setDialog("checkout")}>Continue to payment <ChevronRight size={17} /></button><p className="secure-note"><Check size={13} /> Secure checkout · Inventory updates automatically</p>
            </aside></div>
          </div>}

          {page === "Customers" && <CustomerWorkspace role={databaseRole ?? "ADMIN"} currency={storeSettings.currency} language={voiceLanguage} />}

          {page === "Products" && <div className="products-page">
            <SectionTitle eyebrow="INVENTORY" title="Your products" action={databaseRole === "CASHIER" ? undefined : <button className="button button-accent" onClick={() => startProductEdit(null)}><Plus size={16} />Add product</button>} />
            <div className="products-summary-row"><div className="inventory-summary"><span className="inventory-icon"><Package size={18} /></span><span><strong>{products.length} products</strong><small>Across {categories.length - 1} categories</small></span></div><div className="inventory-summary"><span className="inventory-icon inventory-alert"><Activity size={18} /></span><span><strong>{lowStock} need attention</strong><small>At or below reorder level</small></span></div><div className="products-toolbar"><label className="search-field"><Search size={16} /><input placeholder="Search products..." value={tableSearch} onChange={(event) => { setTableSearch(event.target.value); setProductsPage(1); }} /></label><select className="select-small" aria-label="Filter by category" value={category} onChange={(event) => { setCategory(event.target.value); setProductsPage(1); }}><option>All items</option>{productCategories.map((item) => <option key={item.id}>{item.name}</option>)}</select><select className="select-small" aria-label="Sort products" onChange={(event) => setProducts((current) => [...current].sort((a, b) => event.target.value === "price" ? a.price - b.price : a.name.localeCompare(b.name)))}><option value="name">Name A–Z</option><option value="price">Price: low to high</option></select></div></div>
            <section className="panel products-table-panel"><div className="panel-heading"><div><p className="eyebrow">PRODUCT CATALOG</p><h2>All products <span className="heading-count">{products.length}</span></h2></div><button className="icon-button tiny" aria-label="More product actions"><Ellipsis size={18} /></button></div>
              <div className="table-scroll"><table className="data-table product-table"><thead><tr><th>PRODUCT</th><th>CATEGORY</th><th>PRICE</th><th>IN STOCK</th><th>STATUS</th><th></th></tr></thead><tbody>
                {visibleProductsRows.map((product, index) => <tr key={product.id}><td><span className="product-cell"><span className={`product-thumb thumb-${index % 4}`}><ProductPicture image={product.emoji} /></span><span><strong>{product.name}</strong><small>{product.sku ?? `SKU-${String(product.id).padStart(4, "0")}`}</small></span></span></td><td><span className="category-label">{product.category}</span></td><td className="amount-cell">{money(product.price)} / {product.unit.toLowerCase()}</td><td><span className={product.stock <= product.reorderLevel ? "stock-low" : ""}>{product.madeToOrder ? `can make ${product.stock}` : `${product.stock} ${product.unit.toLowerCase()}`}</span></td><td><span className={`status-pill ${product.stock === 0 ? "status-muted" : product.stock <= product.reorderLevel ? "status-low" : ""}`}><span />{product.madeToOrder ? product.stock > 0 ? "Cooked to order" : "Materials low" : product.stock === 0 ? "Out of stock" : product.stock <= product.reorderLevel ? "Low stock" : "In stock"}</span></td><td>{databaseRole !== "CASHIER" && <div className="row-actions"><button className="icon-button tiny" aria-label={`Edit ${product.name}`} onClick={() => startProductEdit(product)}><Settings size={15} /></button><button className="icon-button tiny delete-button" aria-label={`Delete ${product.name}`} onClick={() => { setEditingProduct(product); setDialog("delete-product"); }}><X size={16} /></button></div>}</td></tr>)}
              </tbody></table></div>{products.length === 0 ? <div className="empty-state"><Package size={24} /><strong>Your catalog is empty</strong><span>Add a product to start selling.</span></div> : filteredCatalog.length === 0 ? <div className="empty-state"><Search size={24} /><strong>No matching products</strong><span>Try a different search or category filter.</span></div> : <Pagination currentPage={productsCurrentPage} pageCount={productsPageCount} onChange={setProductsPage} />}
            </section>
          </div>}

          {page === "Categories" && <div className="categories-page">
            <SectionTitle eyebrow="PRODUCT CATALOG" title="Categories" action={<button className="button button-accent" onClick={() => startCategoryEdit(null)}><Plus size={15} />Add category</button>} />
            <section className="panel products-table-panel"><div className="panel-heading"><div><p className="eyebrow">PRODUCT CLASSIFICATION</p><h2>All categories</h2></div><label className="search-field inventory-search"><Search size={15} /><input placeholder="Search categories..." value={categorySearch} onChange={(event) => { setCategorySearch(event.target.value); setPageNumber(1); }} /></label></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>CATEGORY</th><th>PRODUCTS</th><th>ACTIONS</th></tr></thead><tbody>{visibleCategoryRows.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.productCount}</td><td><div className="row-actions"><button className="icon-button tiny" aria-label={`Edit ${item.name}`} onClick={() => startCategoryEdit(item)}><Settings size={15} /></button><button className="icon-button tiny delete-button" aria-label={`Delete ${item.name}`} onClick={() => { setCategoryDeleteTarget(item); setDialog("confirm-category-delete"); }}><X size={15} /></button></div></td></tr>)}</tbody></table>{categoryRows.length === 0 && <div className="empty-state"><Tag size={22} /><strong>No categories found</strong><span>Create a category or change the search.</span></div>}</div>
              <Pagination currentPage={categoryCurrentPage} pageCount={categoryPageCount} onChange={setPageNumber} />
            </section>
          </div>}

          {page === "Orders" && <div className="orders-page">
            <SectionTitle eyebrow="TRANSACTIONS" title="Orders" action={<button className="button button-outline" onClick={exportCsv}><Download size={15} />Export</button>} />
            <div className="order-summary-cards"><div className="order-summary-card"><span className="summary-small-icon"><ShoppingBag size={16} /></span><span><small>Total orders</small><strong>{totalOrderCount}</strong></span></div><div className="order-summary-card"><span className="summary-small-icon"><Wallet size={16} /></span><span><small>Net revenue</small><strong>{money(recentOrderRevenue)}</strong></span></div><div className="order-summary-card"><span className="summary-small-icon"><Clock3 size={16} /></span><span><small>Average order</small><strong>{money(totalOrderCount ? decimal(recentOrderRevenue).div(totalOrderCount) : 0)}</strong></span><span className="summary-caption">All recorded orders</span></div></div>
            <section className="panel orders-table-panel"><div className="panel-heading orders-tools"><div><p className="eyebrow">ALL TRANSACTIONS</p><h2>Order history</h2></div><div className="table-toolbar"><label className="search-field"><Search size={15} /><input placeholder="Search order..." value={tableSearch} onChange={(event) => { setTableSearch(event.target.value); setOrdersPage(1); }} /></label><select className="select-small" value={orderStatusFilter} onChange={(event) => { setOrderStatusFilter(event.target.value); setOrdersPage(1); }} aria-label="Filter orders by status"><option value="ALL">All statuses</option><option value="COMPLETED">Completed</option><option value="REFUNDED">Refunded</option></select></div></div>{renderOrdersTable(filteredOrders)}<Pagination currentPage={ordersPage} pageCount={Math.max(1, Math.ceil(ordersTotalCount / 10))} onChange={setOrdersPage} /></section>
          </div>}

          {page === "Inventory" && <div className="inventory-page">
            <SectionTitle eyebrow="STOCK CONTROL" title="Inventory" action={<button className="button button-accent" onClick={() => { setFormError(""); setDraftProductId(String(stockedProducts[0]?.id ?? "")); setDraftDirection("ADD"); setDraftQuantity("1"); setDraftReason("CORRECTION"); setDraftNote(""); setDialog("adjustment"); }}><Plus size={15} />Adjust stock</button>} />
            <div className="inventory-overview">
              <article className="panel inventory-overview-card"><span className="inventory-icon"><Package size={18} /></span><span><small>Active SKUs</small><strong>{stockedProducts.length}</strong></span></article>
              <article className="panel inventory-overview-card"><span className="inventory-icon inventory-alert"><Activity size={18} /></span><span><small>Low / out of stock</small><strong>{lowStock}</strong></span></article>
              <article className="panel inventory-overview-card"><span className="inventory-icon"><Wallet size={18} /></span><span><small>Stock value</small><strong>{money(stockedProducts.reduce((sum, product) => sum + product.stock * product.costPrice, 0))}</strong></span></article>
            </div>
            <section className="panel products-table-panel"><div className="panel-heading"><div><p className="eyebrow">CURRENT ON-HAND STOCK</p><h2>Stock list</h2></div><label className="search-field inventory-search"><Search size={15} /><input placeholder="Find a product..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>QUANTITY</th><th>REORDER LEVEL</th><th>UNIT COST</th><th>STOCK VALUE</th><th>STATUS</th><th></th></tr></thead><tbody>
                {visibleInventoryProducts.map((product, index) => <tr key={product.id}><td><span className="product-cell"><span className={`product-thumb thumb-${index % 4}`}><ProductPicture image={product.emoji} /></span><span><strong>{product.name}</strong><small>{product.sku}</small></span></span></td><td className="amount-cell">{product.stock} {product.unit.toLowerCase()}</td><td>{product.reorderLevel} {product.unit.toLowerCase()}</td><td>{money(product.costPrice)}</td><td className="amount-cell">{money(product.stock * product.costPrice)}</td><td><span className={`status-pill ${product.stock === 0 ? "status-muted" : product.stock <= product.reorderLevel ? "status-low" : ""}`}><span />{product.stock === 0 ? "Out of stock" : product.stock <= product.reorderLevel ? "Low" : "In stock"}</span></td><td><button className="button button-outline table-action" onClick={() => { setFormError(""); setDraftProductId(String(product.id)); setDraftDirection("ADD"); setDraftQuantity("1"); setDraftReason("CORRECTION"); setDraftNote(""); setDialog("adjustment"); }}>Adjust</button></td></tr>)}
              </tbody></table>{filteredInventoryProducts.length === 0 && <div className="empty-state"><Search size={22} /><strong>No matching stock items</strong></div>}<Pagination currentPage={inventoryProductsCurrentPage} pageCount={inventoryProductsPageCount} onChange={setPageNumber} /></div>
            </section>
            <section className="panel movement-panel"><div className="panel-heading"><div><p className="eyebrow">AUDIT TRAIL</p><h2>Stock movement log</h2></div><span className="muted-cell">Latest {Math.min(inventoryMovements.length, 100)} movements</span></div><div className="table-scroll"><table className="data-table"><thead><tr><th>DATE</th><th>PRODUCT</th><th>TYPE</th><th>QUANTITY</th><th>USER</th><th>NOTE</th></tr></thead><tbody>{visibleMovements.map((movement) => <tr key={movement.id}><td className="muted-cell">{new Date(movement.createdAt).toLocaleString()}</td><td>{movement.productName}</td><td><span className="category-label">{movement.reason}</span></td><td className={movement.quantity < 0 ? "stock-low" : "amount-cell"}>{movement.quantity > 0 ? "+" : ""}{movement.quantity}</td><td>{movement.user}</td><td>{movement.note || "—"}</td></tr>)}</tbody></table>{inventoryMovements.length === 0 && <div className="empty-state"><Activity size={22} /><strong>No stock movements yet</strong><span>Adjustments, sales, receipts and returns appear here.</span></div>}<Pagination currentPage={movementsCurrentPage} pageCount={movementsPageCount} onChange={setPageNumber} /></div></section>
          </div>}

          {page === "Purchases" && <div className="purchases-page">
            <SectionTitle eyebrow="SUPPLIER ORDERS" title="Purchases" action={<button className="button button-accent" onClick={() => startPurchaseEdit(null)}><Plus size={15} />New purchase</button>} />
            <div className="purchase-summary-cards"><article className="panel purchase-summary"><span><small>Purchase value</small><strong>{money(totalPurchases)}</strong></span><Package size={18} /></article><article className="panel purchase-summary"><span><small>Pending receipts</small><strong>{purchases.filter((purchase) => purchase.status === "PENDING").length}</strong></span><Clock3 size={18} /></article><article className="panel purchase-summary"><span><small>Supplier balance</small><strong>{money(suppliers.reduce((sum, supplier) => sum + supplier.balanceOwed, 0))}</strong></span><Wallet size={18} /></article></div>
            <section className="panel products-table-panel"><div className="panel-heading purchase-toolbar"><div><p className="eyebrow">PURCHASE REGISTER</p><h2>Purchase list</h2></div><div className="table-toolbar"><label className="search-field"><Search size={15} /><input placeholder="Invoice or supplier" value={tableSearch} onChange={(event) => { setTableSearch(event.target.value); setPageNumber(1); }} /></label><select className="select-small" value={purchaseStatusFilter} onChange={(event) => { setPurchaseStatusFilter(event.target.value); setPageNumber(1); }} aria-label="Filter purchase status"><option value="ALL">All statuses</option><option value="PENDING">Pending</option><option value="RECEIVED">Received</option><option value="CANCELLED">Cancelled</option></select><select className="select-small" value={purchaseSupplierFilter} onChange={(event) => { setPurchaseSupplierFilter(event.target.value); setPageNumber(1); }} aria-label="Filter purchase supplier"><option value="ALL">All suppliers</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}</select></div><div className="date-filter-row"><label>From<input type="date" value={purchaseFrom} onChange={(event) => { setPurchaseFrom(event.target.value); setPageNumber(1); }} /></label><label>To<input type="date" value={purchaseTo} onChange={(event) => { setPurchaseTo(event.target.value); setPageNumber(1); }} /></label></div></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>INVOICE</th><th>DATE</th><th>SUPPLIER</th><th>ITEMS</th><th>TOTAL</th><th>PAYMENT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{visiblePurchases.map((purchase) => <tr key={purchase.id}><td><button className="order-link" onClick={() => { setSelectedPurchase(purchase); setFormError(""); setDialog("purchase-detail"); }}>{purchase.invoiceNumber}</button></td><td>{purchase.date}</td><td>{purchase.supplierName}</td><td>{purchase.items.reduce((sum, item) => sum + item.quantity, 0)} units</td><td className="amount-cell">{money(purchase.total)}</td><td><span className="category-label">{purchase.paymentStatus}</span></td><td><span className={`status-pill ${purchase.status === "CANCELLED" ? "status-muted" : purchase.status === "PENDING" ? "status-low" : ""}`}><span />{purchase.status}</span></td><td><div className="purchase-row-actions">{purchase.status === "PENDING" && <><button className="text-link" onClick={() => startPurchaseEdit(purchase)} disabled={purchase.amountPaid > 0}>Edit</button><button className="text-link" onClick={() => changePurchaseStatus(purchase, "receive")}>Receive</button>{purchase.amountPaid === 0 && <><button className="text-link" onClick={() => { setSelectedPurchase(purchase); setDialog("confirm-purchase-cancel"); }}>Cancel</button><button className="icon-button tiny delete-button" aria-label={`Delete ${purchase.invoiceNumber}`} onClick={() => { setSelectedPurchase(purchase); setDialog("confirm-purchase-delete"); }}><X size={15} /></button></>}</>}{purchase.status === "RECEIVED" && <button className="text-link" onClick={() => { setSelectedPurchase(purchase); setPurchaseReturnQuantities({}); setFormError(""); setDialog("purchase-return"); }}>Return stock</button>}</div></td></tr>)}</tbody></table>{filteredPurchases.length === 0 && <div className="empty-state"><ShoppingCart size={22} /><strong>No purchases found</strong><span>Create a purchase to replenish stock.</span></div>}<Pagination currentPage={pageNumber} pageCount={purchasesPageCount} onChange={setPageNumber} /></div>
            </section>
          </div>}

          {page === "Suppliers" && <div className="suppliers-page">
            <SectionTitle eyebrow="VENDOR DIRECTORY" title="Suppliers" action={<button className="button button-accent" onClick={() => startSupplierEdit(null)}><Plus size={15} />Add supplier</button>} />
            <div className="supplier-summary-card panel"><span className="summary-small-icon"><Wallet size={17} /></span><span><small>Total outstanding balance</small><strong>{money(suppliers.reduce((sum, supplier) => sum + supplier.balanceOwed, 0))}</strong></span><span className="summary-caption">{suppliers.length} active suppliers</span></div>
            <section className="panel products-table-panel"><div className="panel-heading"><div><p className="eyebrow">SUPPLIER DIRECTORY</p><h2>All suppliers</h2></div><label className="search-field inventory-search"><Search size={15} /><input placeholder="Search suppliers..." value={tableSearch} onChange={(event) => { setTableSearch(event.target.value); setPageNumber(1); }} /></label></div><div className="table-scroll"><table className="data-table"><thead><tr><th>SUPPLIER</th><th>CONTACT</th><th>ADDRESS</th><th>OPEN BALANCE</th><th>ACTIONS</th></tr></thead><tbody>{visibleSuppliers.map((supplier) => <tr key={supplier.id}><td><strong>{supplier.name}</strong></td><td><span className="supplier-contact">{supplier.email || "—"}<small>{supplier.phone || "No phone"}</small></span></td><td>{supplier.address || "—"}</td><td className="amount-cell">{money(supplier.balanceOwed)}</td><td><div className="row-actions"><button className="text-link" onClick={() => { setSelectedSupplier(supplier); setPaymentAmount(""); setPaymentPurchaseId(""); setFormError(""); setDialog("supplier-payment"); }}>Record payment</button><button className="icon-button tiny" aria-label={`Edit ${supplier.name}`} onClick={() => startSupplierEdit(supplier)}><Settings size={15} /></button><button className="icon-button tiny delete-button" aria-label={`Delete ${supplier.name}`} onClick={() => { setSelectedSupplier(supplier); setDialog("confirm-supplier-delete"); }}><X size={15} /></button></div></td></tr>)}</tbody></table>{suppliers.length === 0 && <div className="empty-state"><Users size={22} /><strong>No suppliers yet</strong><span>Add a supplier to start tracking purchases.</span></div>}<Pagination currentPage={suppliersCurrentPage} pageCount={suppliersPageCount} onChange={setPageNumber} /></div></section>
          </div>}

          {page === "Expenses" && <div className="expenses-page">
            <SectionTitle eyebrow="OPERATING COSTS" title="Expenses" action={<div className="section-actions"><button className="button button-outline" onClick={() => startExpenseCategoryEdit(null)}><Tag size={15} />Categories</button><button className="button button-accent" onClick={() => startExpenseEdit(null)}><Plus size={15} />Add expense</button></div>} />
            <div className="expense-total-card"><span><small>Expenses in selected range</small><strong>{money(filteredExpenseTotal)}</strong></span><span className="expense-total-note">{filteredExpenses.length} entries</span></div>
            <section className="panel products-table-panel"><div className="panel-heading expense-toolbar"><div><p className="eyebrow">EXPENSE REGISTER</p><h2>All expenses</h2></div><div className="table-toolbar"><label className="search-field"><Search size={15} /><input placeholder="Search expenses..." value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} /></label><select className="select-small" value={expenseCategoryFilter} onChange={(event) => setExpenseCategoryFilter(event.target.value)} aria-label="Filter expense category"><option value="ALL">All categories</option>{expenseCategories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></div><div className="date-filter-row"><label>From<input type="date" value={expenseFrom} onChange={(event) => setExpenseFrom(event.target.value)} /></label><label>To<input type="date" value={expenseTo} onChange={(event) => setExpenseTo(event.target.value)} /></label></div></div>
              <div className="table-scroll"><table className="data-table"><thead><tr><th>DATE</th><th>CATEGORY</th><th>DESCRIPTION</th><th>PAYMENT</th><th>RECURRING</th><th>AMOUNT</th><th></th></tr></thead><tbody>{visibleExpenses.map((expense) => <tr key={expense.id}><td>{expense.date}</td><td><span className="category-label">{expense.categoryName}</span></td><td>{expense.description}{expense.receiptUrl && <a className="receipt-link" href={expense.receiptUrl} target="_blank" rel="noreferrer">Receipt</a>}</td><td>{expense.paymentMethod.replace("_", " ")}</td><td>{expense.recurring ? <span className="status-pill"><span />Monthly</span> : "—"}</td><td className="amount-cell">{money(expense.amount)}</td><td><div className="row-actions"><button className="icon-button tiny" aria-label={`Edit ${expense.description}`} onClick={() => startExpenseEdit(expense)}><Settings size={15} /></button><button className="icon-button tiny delete-button" aria-label={`Delete ${expense.description}`} onClick={() => { setEditingExpense(expense); setDialog("confirm-expense-delete"); }}><X size={15} /></button></div></td></tr>)}</tbody></table>{filteredExpenses.length === 0 && <div className="empty-state"><Wallet size={22} /><strong>No expenses found</strong><span>Add an expense or change the selected filters.</span></div>}<Pagination currentPage={pageNumber} pageCount={expensesPageCount} onChange={setPageNumber} /></div>
            </section>
          </div>}

          {page === "Reports" && <div className="reports-page">
            <div className="print-brand">{storeSettings.logoUrl ? <Image src="/logo" alt={storeSettings.businessName} width={190} height={58} unoptimized /> : <strong>{storeSettings.businessName}</strong>}<span>{storeSettings.address}{storeSettings.phone ? ` · ${storeSettings.phone}` : ""}</span></div>
            <SectionTitle eyebrow="INSIGHTS & ANALYTICS" title="Reports" action={<button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Export PDF</button>} />
            {reportKind !== "Receivables" && <div className="report-filter-bar"><span><CalendarDays size={16} />Report period</span><div className="report-periods">{["Today", "7 days", "30 days", "Custom"].map((item) => <button key={item} className={reportPeriod === item ? "report-period active" : "report-period"} onClick={() => { setReportPeriod(item); if (databaseConnected) void loadReportData(item, reportFrom, reportTo); }}>{item}</button>)}</div>{reportPeriod === "Custom" && <div className="custom-date-range"><label>From<input type="date" value={reportFrom} onChange={(event) => { const value = event.target.value; setReportFrom(value); if (databaseConnected) void loadReportData("Custom", value, reportTo); }} /></label><label>To<input type="date" value={reportTo} onChange={(event) => { const value = event.target.value; setReportTo(value); if (databaseConnected) void loadReportData("Custom", reportFrom, value); }} /></label></div>}<button className="button button-accent report-export" onClick={exportReportCsv}><Download size={15} />Export CSV</button></div>}
            {reportKind === "Receivables" && <div className="report-filter-bar"><span><CalendarDays size={16} />Current balances</span><button className="button button-accent report-export" onClick={exportReportCsv}><Download size={15} />Export CSV</button></div>}
            <div className="report-kind-tabs" role="tablist" aria-label="Report type">{["Sales", "Purchases", "Supplier balances", "Receivables", "Expenses", "Stock valuation", "Profit & Loss"].map((item) => <button key={item} role="tab" aria-selected={reportKind === item} className={reportKind === item ? "report-kind-tab active" : "report-kind-tab"} onClick={() => setReportKind(item)}>{item}</button>)}</div>
            {reportError && <p className="report-error" role="alert">{reportError}</p>}
            {reportLoading && <div className="loading-banner"><span />Updating report data…</div>}
            {reportKind === "Sales" && <>
            <div className="report-stats"><div className="report-stat"><span>Total revenue</span><strong>{money(reportRevenue)}</strong><small>Sales less refunds in selected period</small></div><div className="report-stat"><span>Orders placed</span><strong>{reportOrderCount}</strong><small>Orders created in selected period</small></div><div className="report-stat"><span>Avg. order value</span><strong>{money(reportOrderCount ? decimal(reportRevenue).div(reportOrderCount) : 0)}</strong><small>Net revenue per order</small></div><div className="report-stat"><span>Estimated profit</span><strong>{money(reportProfit)}</strong><small>Revenue less tax and cost of goods</small></div></div>
            <div className="reports-charts"><section className="panel report-chart-panel"><div className="panel-heading"><div><p className="eyebrow">REVENUE TRENDS</p><h2>Sales over time</h2></div><span className="growth-tag">{reportPeriod}</span></div>{reportSalesSeries.length ? <div className="report-line-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={reportSalesSeries} margin={{ top: 10, right: 15, left: -18, bottom: 0 }}><CartesianGrid vertical={false} stroke="#eeefeb" strokeDasharray="3 5" /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} dy={12} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "#999b95", fontSize: 11 }} tickFormatter={(value: number) => money(value)} /><Tooltip formatter={(value) => [money(Number(value)), "Sales"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /><Line type="monotone" dataKey="sales" stroke="#D2FF4C" strokeWidth={3} dot={false} /></LineChart></ResponsiveContainer></div> : <div className="empty-state"><BarChart3 size={22} /><strong>No sales in this period</strong><span>Sales will appear here when recorded.</span></div>}</section>
              <section className="panel report-chart-panel"><div className="panel-heading"><div><p className="eyebrow">BEST PERFORMERS</p><h2>Products by revenue</h2></div><button className="icon-button tiny" aria-label="Product chart options"><Ellipsis size={18} /></button></div><div className="bar-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={reportProductRows.slice(0, 5).map((product) => ({ name: product.name.split(" ").slice(0, 2).join(" "), sales: product.revenue }))} layout="vertical" margin={{ top: 0, right: 12, left: 3, bottom: 0 }}><CartesianGrid horizontal={false} stroke="#eeefeb" /><XAxis type="number" hide /><YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "#777970", fontSize: 11 }} width={74} /><Tooltip formatter={(value) => [money(Number(value)), "Revenue"]} contentStyle={{ border: "1px solid #eeefeb", borderRadius: 12, fontSize: 12 }} /><Bar dataKey="sales" fill="#D2FF4C" radius={[0, 5, 5, 0]} barSize={13} /></BarChart></ResponsiveContainer></div></section></div>
            <section className="panel product-report-panel"><div className="panel-heading"><div><p className="eyebrow">PERFORMANCE BREAKDOWN</p><h2>Product-wise report</h2></div><button className="text-link" onClick={exportReportCsv}>Download CSV <Download size={14} /></button></div><div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>CATEGORY</th><th>UNITS SOLD</th><th>REVENUE</th><th>EST. PROFIT</th></tr></thead><tbody>{reportProductRows.map((product, index) => { const catalogItem = products.find((item) => item.name === product.name); return <tr key={product.name}><td><span className="product-cell"><span className={`product-thumb thumb-${index % 4}`}><ProductPicture image={catalogItem?.emoji ?? "📦"} /></span><span><strong>{product.name}</strong><small>{catalogItem?.sku ?? "—"}</small></span></span></td><td>{product.category}</td><td>{product.unitsSold}</td><td className="amount-cell">{money(product.revenue)}</td><td>{money(product.estimatedProfit)}</td></tr>; })}</tbody></table>{reportProductRows.length === 0 && <div className="empty-state"><Package size={22} /><strong>No product sales</strong><span>No completed sales in this period.</span></div>}</div></section>
            <section className="panel category-report-panel"><div className="panel-heading"><div><p className="eyebrow">CATEGORY BREAKDOWN</p><h2>Category-wise report</h2></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>CATEGORY</th><th>UNITS SOLD</th><th>REVENUE</th></tr></thead><tbody>{reportCategoryRows.map((categoryRow) => <tr key={categoryRow.category}><td>{categoryRow.category}</td><td>{categoryRow.unitsSold}</td><td className="amount-cell">{money(categoryRow.revenue)}</td></tr>)}</tbody></table></div></section>
            </>}
            {reportKind === "Purchases" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">PROCUREMENT</p><h2>Purchase report</h2></div><strong>{money(reportData?.summary.purchases ?? 0)} total</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>INVOICE</th><th>DATE</th><th>SUPPLIER</th><th>STATUS</th><th>PAYMENT</th><th>TOTAL</th></tr></thead><tbody>{(reportData?.purchases ?? []).map((purchase) => <tr key={purchase.invoiceNumber}><td>{purchase.invoiceNumber}</td><td>{purchase.date}</td><td>{purchase.supplier}</td><td>{purchase.status}</td><td>{purchase.paymentStatus}</td><td className="amount-cell">{money(purchase.total)}</td></tr>)}</tbody></table>{!reportData?.purchases.length && <div className="empty-state"><ShoppingCart size={22} /><strong>No purchases in this period</strong></div>}</div></section>}
            {reportKind === "Supplier balances" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">PAYABLES</p><h2>Supplier balances</h2></div><strong>{money((reportData?.supplierBalances ?? []).reduce((sum, supplier) => sum.plus(supplier.balanceOwed), decimal(0)))} outstanding</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>SUPPLIER</th><th>OPEN BALANCE</th></tr></thead><tbody>{(reportData?.supplierBalances ?? []).map((supplier) => <tr key={supplier.id}><td>{supplier.name}</td><td className="amount-cell">{money(supplier.balanceOwed)}</td></tr>)}</tbody></table></div></section>}
            {reportKind === "Receivables" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">CUSTOMER ACCOUNTS</p><h2>Receivables report</h2></div><strong>{money(Number(receivablesData?.totalReceivable ?? 0))} due</strong></div><div className="order-summary-cards receivables-summary"><div className="order-summary-card"><span><small>Total due</small><strong>{money(Number(receivablesData?.totalReceivable ?? 0))}</strong></span></div><div className="order-summary-card"><span><small>Customer advances</small><strong>{money(Number(receivablesData?.totalAdvance ?? 0))}</strong></span></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>ACCOUNT</th><th>BALANCE</th></tr></thead><tbody>{(receivablesData?.customers ?? []).map((customer) => <tr key={customer.id}><td>{customer.name}</td><td>{customer.phone || "—"}</td><td>{Number(customer.balance) > 0 ? "Due" : "Advance"}</td><td className="amount-cell">{money(Math.abs(Number(customer.balance)))}</td></tr>)}</tbody></table>{!receivablesData?.customers.length && !reportLoading && <div className="empty-state"><Users size={22} /><strong>No outstanding customer balances</strong><span>Credit balances and advances will appear here.</span></div>}</div></section>}
            {reportKind === "Expenses" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">OPERATING COSTS</p><h2>Expense report</h2></div><strong>{money(reportData?.summary.expenseTotal ?? 0)} total</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>DATE</th><th>CATEGORY</th><th>DESCRIPTION</th><th>AMOUNT</th></tr></thead><tbody>{(reportData?.expenses ?? []).map((expense) => <tr key={expense.id}><td>{expense.date}</td><td>{expense.category}</td><td>{expense.description}</td><td className="amount-cell">{money(expense.amount)}</td></tr>)}</tbody></table></div></section>}
            {reportKind === "Stock valuation" && <section className="panel report-detail-panel"><div className="panel-heading"><div><p className="eyebrow">CURRENT INVENTORY</p><h2>Stock valuation</h2></div><strong>{money(reportData?.summary.stockValue ?? 0)} total value</strong></div><div className="table-scroll"><table className="data-table"><thead><tr><th>PRODUCT</th><th>SKU</th><th>CATEGORY</th><th>QUANTITY</th><th>UNIT COST</th><th>VALUE</th></tr></thead><tbody>{(reportData?.stockValuation ?? []).map((product) => <tr key={product.id}><td>{product.name}</td><td>{product.sku}</td><td>{product.category}</td><td>{product.quantity}</td><td>{money(product.unitCost)}</td><td className="amount-cell">{money(product.value)}</td></tr>)}</tbody></table></div></section>}
            {reportKind === "Profit & Loss" && <div className="report-stats pnl-stats"><div className="report-stat"><span>Revenue</span><strong>{money(reportData?.summary.grossRevenue ?? 0)}</strong></div><div className="report-stat"><span>Cost of goods</span><strong>{money(reportData?.summary.costOfGoods ?? 0)}</strong></div><div className="report-stat"><span>Tax</span><strong>{money(reportData?.summary.tax ?? 0)}</strong></div><div className="report-stat"><span>Wasted or lost</span><strong>{money(reportData?.summary.waste ?? 0)}</strong></div><div className="report-stat"><span>Operating expenses</span><strong>{money(reportData?.summary.expenseTotal ?? 0)}</strong></div><div className="report-stat pnl-total"><span>Net profit</span><strong>{money(reportData?.summary.netProfit ?? 0)}</strong><small>Revenue less tax, cost of goods, waste and expenses</small></div></div>}
          </div>}

          {page === "Raw materials" && kitchen && <MaterialsPage key={`materials-${voiceChanges}`} average={average} money={money} onNotice={addNotice} onChanged={() => void refreshKitchen()} />}
          {page === "Recipes" && kitchen && <RecipesPage key={`recipes-${voiceChanges}`} average={average} money={money} categories={productCategories.map((item) => item.name)} readyProducts={stockedProducts}
            onNotice={addNotice} onChanged={() => void refreshKitchen()} onOpenMaterials={() => navigate("Raw materials")} />}
          {page === "Profit" && <ProfitPage key={`profit-${voiceChanges}`} products={products} kitchen={kitchen} money={money} />}

          {account?.isSuperAdmin && <>
            {page === "Accounts" && <AccountsPage key="staff" kind="staff" onNotice={addNotice} />}
            {page === "Demo users" && <AccountsPage key="demo" kind="demo" onNotice={addNotice} />}
            {page === "Activity log" && <ActivityPage />}
          </>}

          {page === "Settings" && <div className="settings-page"><SectionTitle eyebrow="YOUR WORKSPACE" title="Settings" /><div className="settings-layout"><section className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">STORE PROFILE</p><h2>Business information</h2></div></div>
            <form className="settings-business-form" onSubmit={saveStoreSettings}>
              <div className="store-profile"><span className="store-profile-mark">{settingsLogo || settingsDraft.logoUrl ? <Image src={settingsLogo ?? settingsDraft.logoUrl ?? ""} alt="Business logo preview" width={43} height={43} unoptimized /> : settingsDraft.businessName.slice(0, 1).toUpperCase()}</span><div><strong>{settingsDraft.businessName || "Your business"}</strong><small>Business logo · PNG, JPG, WebP, GIF or AVIF up to 1.8 MB</small></div><label className="button button-outline logo-upload-button"><Upload size={15} />Upload logo<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={(event) => { const file = event.target.files?.[0]; if (file) readImageFile(file, setSettingsLogo); event.currentTarget.value = ""; }} /></label></div>
              {formError && <p className="form-error" role="alert">{formError}</p>}
              <label className="settings-label">Business name<input required value={settingsDraft.businessName} onChange={(event) => setSettingsDraft((current) => ({ ...current, businessName: event.target.value }))} /></label>
              <label className="settings-label">Business address<input value={settingsDraft.address ?? ""} onChange={(event) => setSettingsDraft((current) => ({ ...current, address: event.target.value }))} /></label>
              <div className="settings-two-col"><label className="settings-label">Phone<input value={settingsDraft.phone ?? ""} onChange={(event) => setSettingsDraft((current) => ({ ...current, phone: event.target.value }))} /></label><label className="settings-label">Currency<select value={settingsDraft.currency} onChange={(event) => setSettingsDraft((current) => ({ ...current, currency: event.target.value }))}><option value="PKR">PKR — Pakistani Rupee</option><option value="USD">USD — US Dollar</option><option value="EUR">EUR — Euro</option><option value="GBP">GBP — British Pound</option><option value="CAD">CAD — Canadian Dollar</option><option value="AUD">AUD — Australian Dollar</option></select></label></div>
              <label className="settings-label settings-tax-label">Tax rate (%)<input type="number" min="0" max="100" step="0.01" value={settingsDraft.taxRate} onChange={(event) => setSettingsDraft((current) => ({ ...current, taxRate: Number(event.target.value) }))} /></label>
              {connectionError && <p className="form-error" role="alert">{connectionError}</p>}
              <div className="settings-form-actions"><button className="button button-accent" type="submit">Save business settings</button></div>
            </form>
          </section></div><VoiceAliasSettings /></div>}

        </div>
        <footer className="app-footer"><span>© {new Date().getFullYear()} {storeSettings.businessName}</span><span>Store operations workspace</span></footer>
      </div>
      <nav className="mobile-nav">{renderNavigation(true)}</nav>
      <Presence features={account?.features ?? []} businessType={storeSettings.businessType} recipeMode={storeSettings.recipeMode} />
      {account?.features.includes("Voice") && <VoiceAssistant
        language={voiceLanguage}
        onLanguageChange={setVoiceLanguage}
        speakReplies={speakVoiceReplies}
        onSpeakRepliesChange={setSpeakVoiceReplies}
        autoSave={autoSaveVoice}
        onAutoSaveChange={setAutoSaveVoice}
        onRecordsChanged={() => void refreshAfterVoiceChange()}
        onPrintOrder={printVoiceOrder}
        canOpenPage={canOpen}
        onOpenPage={navigate}
        kitchen={kitchen}
      />}
      {notice && <div className="toast"><span className="toast-check"><Check size={14} /></span>{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}

      {dialog === "product" && <Modal title={editingProduct ? "Edit product" : "Add a product"} onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveProduct}><PhotoField image={draftPhoto || (editingProduct?.emoji ?? "📦")} onChange={setDraftPhoto} /><label>Product name<input autoFocus required value={draftName} onChange={(event) => setDraftName(event.target.value)} /></label><label>Category<input required list="product-category-options" value={draftCategory} onChange={(event) => setDraftCategory(event.target.value)} /><datalist id="product-category-options">{productCategories.map((item) => <option key={item.id} value={item.name} />)}</datalist></label><div className="form-grid"><label>Base unit<select value={draftUnit} disabled={Boolean(editingProduct)} onChange={(event) => setDraftUnit(event.target.value as Product["unit"])}><option value="KG">Kilogram (kg)</option><option value="PIECE">Piece</option><option value="LITER">Liter</option></select>{editingProduct && <small>The base unit cannot be changed after creation.</small>}</label><label>Price per {draftUnit.toLowerCase()}<input type="number" min="0.01" step="0.01" value={draftPrice} onChange={(event) => setDraftPrice(event.target.value)} placeholder="0.00" /></label>{!editingProduct?.madeToOrder && <><label>Cost price per {draftUnit.toLowerCase()}<input type="number" min="0" step="0.01" value={draftCostPrice} onChange={(event) => setDraftCostPrice(event.target.value)} placeholder="0.00" /></label><label>Stock quantity<input type="number" min="0" step={draftUnit === "PIECE" ? "1" : "0.001"} value={draftStock} onChange={(event) => setDraftStock(event.target.value)} placeholder="0" disabled={Boolean(editingProduct)} />{editingProduct && <small>Use Inventory for audited stock adjustments.</small>}</label><label>Reorder level<input type="number" min="0" step={draftUnit === "PIECE" ? "1" : "0.001"} value={draftReorderLevel} onChange={(event) => setDraftReorderLevel(event.target.value)} /></label></>}</div>{editingProduct?.madeToOrder ? <p className="modal-label">Its cost and ingredients are on the Recipes page.</p> : kitchen && !editingProduct && <p className="modal-label">This is for ready-made goods such as cold drinks. For something you cook, use the Recipes page.</p>}{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingProduct ? "Save changes" : "Add product"}</button></div></form>
      </Modal>}
      {dialog === "category" && <Modal title={editingCategory ? "Edit category" : "Add category"} onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveCategory}><label>Category name<input autoFocus required value={categoryName} onChange={(event) => setCategoryName(event.target.value)} /></label>{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingCategory ? "Save category" : "Add category"}</button></div></form>
      </Modal>}
      {dialog === "confirm-category-delete" && categoryDeleteTarget && <Modal title="Delete this category?" onClose={() => setDialog(null)}><p className="confirm-copy">Delete <strong>{categoryDeleteTarget.name}</strong>? Categories with associated products cannot be removed.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep category</button><button className="button button-danger" onClick={() => deleteCategory(categoryDeleteTarget)}>Delete category</button></div></Modal>}
      {dialog === "checkout" && <Modal title="Complete your sale" onClose={() => setDialog(null)}>
        <div className="checkout-modal-total"><span>Total due</span><strong>{money(cartTotal)}</strong></div>
        <p className="modal-label">Choose a payment method</p>
        <div className="payment-options">
          <button className={payment === "Card" ? "payment-option selected" : "payment-option"} onClick={() => setPayment("Card")}><CreditCard size={20} /><strong>Card</strong><small>Bank card</small>{payment === "Card" && <Check size={15} className="payment-check" />}</button>
          <button className={payment === "Cash" ? "payment-option selected" : "payment-option"} onClick={() => setPayment("Cash")}><Banknote size={20} /><strong>Cash</strong><small>In-person payment</small>{payment === "Cash" && <Check size={15} className="payment-check" />}</button>
          <button className={payment === "Credit" ? "payment-option selected" : "payment-option"} onClick={() => setPayment("Credit")}><Wallet size={20} /><strong>Credit</strong><small>Customer account</small>{payment === "Credit" && <Check size={15} className="payment-check" />}</button>
        </div>
        {payment === "Credit" && <div className="credit-sale-fields">
          {!selectedCustomerId && <p className="form-error" role="alert">Select a customer in the order details before saving a credit sale.</p>}
          <label>Amount received now<input type="number" min="0" step="0.01" value={creditPaidAmount} onChange={(event) => setCreditPaidAmount(event.target.value)} /></label>
          <small>Any unpaid amount is added to the customer ledger. An overpayment is recorded as an advance.</small>
        </div>}
        <div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Back to order</button><button className="button button-accent" disabled={processingSale || (payment === "Credit" && !selectedCustomerId)} onClick={completeCheckout}>{processingSale ? "Processing…" : payment === "Credit" ? "Save credit sale" : `Charge ${money(cartTotal)}`} <ChevronRight size={16} /></button></div>
      </Modal>}
      {dialog === "receipt" && selectedOrder && <Modal title="Sale complete" onClose={() => setDialog(null)} printable><div className="receipt-success receipt-screen-only"><span><Check size={22} /></span><strong>{selectedOrder.payment === "Credit" ? "Credit sale recorded" : "Payment received"}</strong><small>{selectedOrder.id} · {selectedOrder.date}</small></div><ReceiptDocument order={selectedOrder} settings={storeSettings} money={money} /><div className="modal-actions receipt-screen-only"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Print receipt</button><button className="button button-accent" onClick={() => setDialog(null)}>Done <Check size={15} /></button></div></Modal>}
      {dialog === "order" && selectedOrder && <Modal title={`Order ${selectedOrder.id}`} onClose={() => setDialog(null)} printable><ReceiptDocument order={selectedOrder} settings={storeSettings} money={money} /><div className="modal-actions receipt-screen-only"><button className="button button-outline" onClick={() => window.print()}><Printer size={15} />Print receipt</button>{databaseRole === "ADMIN" && <button className="button button-danger" onClick={() => setDialog("delete-order")}>Delete order</button>}{databaseRole !== "CASHIER" && selectedOrder.status === "Completed" && <button className="button button-danger" onClick={() => setDialog("refund")}>Refund order</button>}</div></Modal>}
      {dialog === "refund" && selectedOrder && <Modal title="Refund this order?" onClose={() => setDialog("order")}><p className="confirm-copy">This will mark <strong>{selectedOrder.id}</strong> as refunded{kitchen ? ". Ready-made goods go back to your stock; cooked food does not, so its cost stays a loss." : " and return the sold items to your inventory."} This action can’t be undone.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog("order")}>Keep order</button><button className="button button-danger" onClick={() => refundOrder(selectedOrder)}>Confirm refund</button></div></Modal>}
      {dialog === "delete-product" && editingProduct && <Modal title="Delete this product?" onClose={() => setDialog(null)}><p className="confirm-copy">Remove <strong>{editingProduct.name}</strong> from your catalog? This product won’t be available for new sales.</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Keep product</button><button className="button button-danger" onClick={() => deleteProduct(editingProduct)}>Delete product</button></div></Modal>}
      {dialog === "delete-order" && selectedOrder && <Modal title="Delete this order?" onClose={() => setDialog("order")}><p className="confirm-copy">Permanently remove <strong>{selectedOrder.id}</strong>?{selectedOrder.status === "Completed" ? " Its sold items will be returned to inventory." : " This order has already been refunded."}</p><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog("order")}>Keep order</button><button className="button button-danger" onClick={() => deleteOrder(selectedOrder)}>Delete order</button></div></Modal>}
      {dialog === "adjustment" && <Modal title="Adjust stock" onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveAdjustment}><label>Product<select value={draftProductId} onChange={(event) => setDraftProductId(event.target.value)}>{stockedProducts.map((product) => <option value={product.id} key={product.id}>{product.name} · {product.stock} {product.unit.toLowerCase()} in stock</option>)}</select></label><div className="form-grid"><label>Adjustment<select value={draftDirection} onChange={(event) => setDraftDirection(event.target.value)}><option value="ADD">Add stock</option><option value="REMOVE">Remove stock</option></select></label><label>Quantity<input type="number" min="0.001" step={products.find((product) => product.id === Number(draftProductId))?.unit === "PIECE" ? "1" : "0.001"} value={draftQuantity} onChange={(event) => setDraftQuantity(event.target.value)} /></label></div><label>Reason<select value={draftReason} onChange={(event) => setDraftReason(event.target.value)}><option value="DAMAGED">Damaged</option><option value="EXPIRED">Expired</option><option value="LOST">Lost</option><option value="CORRECTION">Correction</option></select></label><label>Note (optional)<textarea value={draftNote} onChange={(event) => setDraftNote(event.target.value)} rows={2} placeholder="Add context for this adjustment" /></label>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">Save adjustment</button></div></form>
      </Modal>}
      {dialog === "supplier" && <Modal title={editingSupplier ? "Edit supplier" : "Add supplier"} onClose={() => setDialog(null)}>
        <form className="product-form" onSubmit={saveSupplier}><label>Supplier name<input autoFocus required value={draftSupplierName} onChange={(event) => setDraftSupplierName(event.target.value)} /></label><div className="form-grid"><label>Phone<input value={draftSupplierPhone} onChange={(event) => setDraftSupplierPhone(event.target.value)} /></label><label>Email<input type="email" value={draftSupplierEmail} onChange={(event) => setDraftSupplierEmail(event.target.value)} /></label></div><label>Address<input value={draftSupplierAddress} onChange={(event) => setDraftSupplierAddress(event.target.value)} /></label>{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingSupplier ? "Save supplier" : "Add supplier"}</button></div></form>
      </Modal>}
      {dialog === "purchase" && <Modal title={editingPurchase ? "Edit purchase" : "New purchase"} onClose={() => setDialog(null)} wide>
        <form className="product-form" onSubmit={savePurchase}><div className="form-grid"><label>Supplier<select required value={draftPurchaseSupplier} onChange={(event) => setDraftPurchaseSupplier(event.target.value)}><option value="">Select supplier</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}</select></label><label>Invoice number<input required value={draftPurchaseInvoice} onChange={(event) => setDraftPurchaseInvoice(event.target.value)} /></label><label>Purchase date<input type="date" required value={draftPurchaseDate} onChange={(event) => setDraftPurchaseDate(event.target.value)} /></label><label>Initial payment<input type="number" min="0" step="0.01" value={draftPurchasePayment} onChange={(event) => setDraftPurchasePayment(event.target.value)} /></label></div><div className="purchase-lines-heading"><strong>Products</strong><button type="button" className="text-link" onClick={() => setPurchaseLines((current) => [...current, { productId: "", quantity: "1", costPrice: "" }])}><Plus size={14} />Add line</button></div>{purchaseLines.map((line, index) => { const unit = products.find((product) => product.id === Number(line.productId))?.unit ?? "PIECE"; return <div className="purchase-line" key={index}><label>Product<select value={line.productId} onChange={(event) => updatePurchaseLine(index, { productId: event.target.value })}><option value="">Select product</option>{stockedProducts.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}</select></label><label>Quantity ({unit.toLowerCase()})<input type="number" min="0.001" step={unit === "PIECE" ? "1" : "0.001"} value={line.quantity} onChange={(event) => updatePurchaseLine(index, { quantity: event.target.value })} /></label><label>Unit cost<input type="number" min="0.01" step="0.01" value={line.costPrice} onChange={(event) => updatePurchaseLine(index, { costPrice: event.target.value })} /></label>{purchaseLines.length > 1 && <button type="button" className="icon-button tiny delete-button" aria-label="Remove purchase line" onClick={() => setPurchaseLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}><X size={15} /></button>}</div>; })}{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">{editingPurchase ? "Save purchase" : "Create purchase"}</button></div></form>
      </Modal>}
      {dialog === "purchase-detail" && selectedPurchase && <Modal title={`Purchase ${selectedPurchase.invoiceNumber}`} onClose={() => setDialog(null)}><div className="order-detail-meta"><span><CalendarDays size={14} />{selectedPurchase.date}</span><span>{selectedPurchase.supplierName}</span><span className="status-pill"><span />{selectedPurchase.status}</span></div><div className="receipt-items">{selectedPurchase.items.map((item, index) => <div key={`${item.productId}-${index}`}><span>{item.quantity} × {item.productName}</span><strong>{money(item.quantity * item.costPrice)}</strong></div>)}<div><span>Total · {selectedPurchase.paymentStatus}</span><strong>{money(selectedPurchase.total)}</strong></div><div><span>Paid</span><strong>{money(selectedPurchase.amountPaid)}</strong></div><div><span>Remaining</span><strong>{money(Math.max(0, selectedPurchase.total - selectedPurchase.amountPaid))}</strong></div></div><div className="modal-actions"><button className="button button-outline" onClick={() => setDialog(null)}>Close</button>{selectedPurchase.status === "PENDING" && <button className="button button-accent" onClick={() => changePurchaseStatus(selectedPurchase, "receive")}>Mark received</button>}</div></Modal>}
      {dialog === "purchase-return" && selectedPurchase && <Modal title="Return purchase items" onClose={() => setDialog(null)}><form className="product-form" onSubmit={(event) => { event.preventDefault(); void returnPurchase(selectedPurchase); }}><p className="confirm-copy">Choose quantities to return to <strong>{selectedPurchase.supplierName}</strong>. Returned units will be removed from stock.</p>{selectedPurchase.items.map((item, index) => { const unit = products.find((product) => product.id === item.productId)?.unit ?? "PIECE"; return <label key={`${item.productId}-${index}`}>{item.productName} · {Math.max(0, item.quantity - item.returnedQuantity)} {unit.toLowerCase()} returnable<input type="number" min="0" max={item.quantity - item.returnedQuantity} step={unit === "PIECE" ? "1" : "0.001"} value={purchaseReturnQuantities[item.id] ?? "0"} onChange={(event) => setPurchaseReturnQuantities((current) => ({ ...current, [item.id]: event.target.value }))} /></label>; })}{formError && <p className="form-error">{formError}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setDialog(null)}>Cancel</button><button className="button button-accent" type="submit">Confirm return</button></div></form></Modal>}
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
