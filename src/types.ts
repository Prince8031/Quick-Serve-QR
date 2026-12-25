export type UserRole = 'SUPER_ADMIN' | 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN' | 'STAFF';

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'COMPLETED'
  | 'CANCELLED';

export type PaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type PaymentMethod = 'CASH' | 'CARD' | 'UPI' | 'SPLIT';
export type TableStatus = 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'BILL_REQUESTED';
export type StockTxType = 'IN' | 'OUT' | 'WASTE' | 'ADJUSTMENT';

export interface User {
  id: string;
  restaurantId: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  address: string;
  phone: string;
  currency: string;
  timezone: string;
  ownerUserId: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StaffMember {
  id: string;
  restaurantId: string;
  userId: string;
  fullName: string;
  email: string;
  role: UserRole;
  shift: string;
  phone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  prepTimeMinutes: number;
  dietaryTag: string;
  imageUrl: string;
  driveFileId: string;
  inventoryItemId: string;
  inventoryUsagePerUnit: number;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantTable {
  id: string;
  restaurantId: string;
  tableNumber: string;
  label: string;
  capacity: number;
  zone: string;
  qrToken: string;
  status: TableStatus;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  restaurantId: string;
  orderId: string;
  menuItemId: string;
  itemName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  notes: string;
  createdAt: string;
}

export interface Order {
  id: string;
  restaurantId: string;
  orderCode: string;
  tableId: string;
  tableNumber: string;
  customerName: string;
  customerNotes: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  serviceChargeRate: number;
  serviceChargeAmount: number;
  discountAmount: number;
  grandTotal: number;
  idempotencyKey: string;
  kitchenStartedAt: string;
  kitchenReadyAt: string;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  elapsedMinutes?: number;
  runningBillId?: string;
}

export interface PaymentRecord {
  id: string;
  restaurantId: string;
  orderId: string;
  orderCode: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  status: 'PENDING' | 'PAID' | 'REJECTED' | 'REFUNDED';
  idempotencyKey: string;
  processedByUserId: string;
  paidAt: string;
  createdAt: string;
  runningBillId?: string;
  orderIds?: string[];
  tableNumber?: string;
  customerName?: string;
  rejectionReason?: string;
  rejectedAt?: string;
}

export interface CustomerPaymentSummary {
  status: PaymentStatus;
  pendingVerification: boolean;
  pendingAmount: number;
  pendingMethod?: string;
  pendingReference: string;
  pendingSubmittedAt: string;
  lastRejected: boolean;
  rejectedMethod?: string;
  rejectedReference: string;
  rejectedReason?: string;
  method: string;
  reference: string;
  paidAmount: number;
  balanceDue: number;
  confirmedAt: string;
  runningBillId?: string;
}

export interface CustomerOrderStatusResponse {
  order: Order;
  receiptNumber: string;
  paymentSummary: CustomerPaymentSummary;
  restaurantInfo: {
    name: string;
    address: string;
    phone: string;
    currency: string;
    currencySymbol: string;
    receiptFooter: string;
  };
  polledAt: string;
}

export type RunningBillStatus = 'OPEN' | 'CLOSED';

export interface RunningBillOrderSummary {
  id: string;
  orderCode: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customerName: string;
  customerNotes: string;
  subtotal: number;
  taxAmount: number;
  serviceChargeAmount: number;
  discountAmount: number;
  grandTotal: number;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
}

export interface RunningBillItem extends OrderItem {
  orderCode: string;
}

export interface RunningBill {
  id: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  customerName: string;
  status: RunningBillStatus;
  paymentStatus: PaymentStatus;
  receiptNumber: string;
  orderIds: string[];
  orderCodes: string[];
  orders: RunningBillOrderSummary[];
  items: RunningBillItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  serviceChargeAmount: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  paymentMethods: PaymentMethod[];
  paymentMethodLabel: string;
  paymentReference: string;
  openedAt: string;
  latestOrderAt?: string;
  itemCount?: number;
  closedAt: string;
  confirmedAt: string;
  paymentSummary: CustomerPaymentSummary;
}

export interface PublicRunningBillResponse {
  runningBill: RunningBill | null;
  receiptNumber: string;
  restaurantInfo: {
    name: string;
    address: string;
    phone: string;
    currency: string;
    currencySymbol: string;
    receiptFooter: string;
  };
  polledAt: string;
}

export interface InventoryItem {
  id: string;
  restaurantId: string;
  sku: string;
  name: string;
  unit: string;
  currentStock: number;
  reorderLevel: number;
  unitCost: number;
  supplier: string;
  isLowStock: boolean;
  updatedAt: string;
  createdAt: string;
}

export interface StockTransaction {
  id: string;
  restaurantId: string;
  inventoryId: string;
  itemName: string;
  type: StockTxType;
  quantityChange: number;
  previousStock: number;
  newStock: number;
  reason: string;
  referenceOrderId: string;
  performedByUserId: string;
  createdAt: string;
}

export interface RestaurantSettings {
  id?: string;
  restaurantId: string;
  taxRatePercent: number;
  serviceChargePercent: number;
  currencySymbol: string;
  autoConfirmOrders: boolean;
  kitchenAlertMinutes: number;
  receiptFooter: string;
  updatedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  restaurantId: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  metadataJson: string;
  createdAt: string;
}

export interface DriveImageFile {
  fileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  viewUrl: string;
  thumbnailUrl: string;
  createdAt?: string;
}

export interface ReportsPayload {
  generatedAt: string;
  summary: {
    grossRevenue: number;
    netSales: number;
    totalTax: number;
    collectedPayments: number;
    orderCount: number;
    cancelledCount: number;
    averageOrderValue: number;
  };
  statusBreakdown: Record<string, number>;
  paymentMethodTotals: Record<PaymentMethod, number>;
  topItems: Array<{
    menuItemId: string;
    itemName: string;
    quantitySold: number;
    revenue: number;
  }>;
  lowStockCount: number;
  lowStockItems: InventoryItem[];
}

export interface PublicQrMenuData {
  restaurant: {
    id: string;
    name: string;
    address: string;
    phone?: string;
    currency: string;
    currencySymbol: string;
    taxRatePercent: number;
    serviceChargePercent: number;
    receiptFooter?: string;
  };
  table: {
    id: string;
    tableNumber: string;
    label: string;
    zone: string;
    qrToken: string;
  };
  categories: Category[];
  menuItems: MenuItem[];
}

export interface AuthSession {
  token: string;
  expiresAt: string;
  user: User;
  restaurant: Restaurant;
}

export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export type BackendMode = 'LIVE_APPS_SCRIPT' | 'LOCAL_SANDBOX';
