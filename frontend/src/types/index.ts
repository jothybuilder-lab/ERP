export type UserRole = 'ADMIN' | 'SITE_ENGINEER';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  phone?: string;
  avatarUrl?: string;
}

export type ProjectStatus = 'PLANNED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';

export interface ClientInfo {
  id: string;
  name: string;
  phone: string;
  email?: string;
  billingAddress: string;
  gstinOrPan?: string;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  siteAddress: string;
  city: string;
  projectType: 'RESIDENTIAL' | 'COMMERCIAL' | 'INFRASTRUCTURE' | 'RENOVATION';
  status: ProjectStatus;
  startDate: string;
  estimatedEndDate: string;
  client: ClientInfo;
  assignedEngineers: { id: string; name: string }[];
  allocatedBudget: number;
  spentBudget: number;
  acceptedQuotationAmount: number;
  totalCollected: number;
}

export type ExpenseCategory =
  | 'MATERIAL'
  | 'LABOUR'
  | 'EQUIPMENT'
  | 'TRANSPORT'
  | 'FUEL'
  | 'FOOD'
  | 'UTILITIES'
  | 'TILES'
  | 'MISCELLANEOUS'
  | 'TEA_SNACKS_MISC'
  | 'OTHER';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ExpenseItem {
  id: string;
  projectId: string;
  projectName: string;
  projectCode?: string;
  invoiceNumber?: string;
  submittedBy: string;
  submissionFrequency: 'DAILY' | 'WEEKLY';
  category: ExpenseCategory;
  date: string;
  amount: number;
  vendorOrPerson: string;
  description: string;
  paymentMode: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
  approvalStatus: ApprovalStatus;
  paymentVerified: boolean;
  rejectionReason?: string;
}

export interface MaterialRecord {
  id: string;
  projectId: string;
  projectName: string;
  projectCode?: string;
  materialName: string;
  category?: string;
  materialCategory?: string;
  unit: string;
  quantity?: number;
  quantityOrdered?: number;
  quantityDelivered?: number;
  unitPrice?: number;
  totalCost?: number;
  deliveryDate: string;
  purchaseDate?: string;
  supplierName: string;
  supplierContact?: string;
  invoiceNumber?: string;
  challanNumber?: string;
  verificationStatus?: string;
  paymentStatus?: string;
  deliveryStatus?: 'RECEIVED' | 'PARTIAL' | 'DAMAGED_RETURNED' | 'REJECTED';
  recordedBy: string;
  notes?: string;
  rejectionReason?: string;
}

export interface LabourLog {
  id: string;
  projectId: string;
  projectName: string;
  workDate: string;
  tradeType: string;
  calculationMethod?: 'AUTOMATIC' | 'MANUAL';
  workerCount: number;
  numberOfDays?: number;
  hours: number;
  wageRate: number;
  totalWage: number;
  paymentStatus: 'PENDING' | 'DISBURSED';
  recordedBy: string;
  notes?: string;
}

export interface ProjectUpdateItem {
  id: string;
  projectId: string;
  updateDate: string;
  workCompleted: string;
  workInProgress: string;
  challenges?: string | null;
  notes?: string | null;
  submittedBy: {
    id: string;
    fullName: string;
    role: string;
  };
  project?: {
    id: string;
    projectCode: string;
    projectName: string;
  };
  createdAt: string;
}

export interface SiteEngineerItem {
  id: string;
  fullName: string;
  email: string;
  phone?: string | null;
  isActive: boolean;
  assignedProjects: Array<{
    id: string;
    projectCode: string;
    projectName: string;
    status: string;
  }>;
  assignmentsCount: number;
  createdAt: string;
}

export interface InAppNotificationItem {
  id: string;
  type: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  message: string;
  projectId?: string;
  projectCode?: string;
  projectName?: string;
  actionUrl: string;
  actionLabel: string;
  createdAt: string;
}


