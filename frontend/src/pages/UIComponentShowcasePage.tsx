import React, { useState } from 'react';
import { Button } from '../components/common/Button';
import { Badge, StatusBadge } from '../components/common/Badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '../components/common/Card';
import { Input } from '../components/common/Input';
import { Select } from '../components/common/Select';
import { Textarea } from '../components/common/Textarea';
import { Modal } from '../components/common/Modal';
import { ConfirmationDialog } from '../components/common/ConfirmationDialog';
import { AlertBanner } from '../components/common/AlertBanner';
import { EmptyState } from '../components/common/EmptyState';
import { LoadingSpinner, TableSkeleton } from '../components/common/LoadingSpinner';
import { MetricCard } from '../components/dashboard/MetricCard';
import { BudgetProgressBar } from '../components/dashboard/BudgetProgressBar';
import {
  Building2,
  HardHat,
  Shield,
  Layers,
  CheckCircle,
  AlertTriangle,
  Info,
  Trash2,
  Receipt,
  Search,
} from 'lucide-react';

export const UIComponentShowcasePage: React.FC = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirmDialogType, setConfirmDialogType] = useState<'danger' | 'warning' | 'success' | 'info' | null>(null);
  const [isLoadingBtn, setIsLoadingBtn] = useState(false);

  return (
    <div className="space-y-8 pb-12">
      {/* Title */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight font-sans">
          UI Component Foundation & Design System
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Standardized UI primitives, accessible form inputs, responsive cards, status indicators, and modal dialogs.
        </p>
      </div>

      {/* 1. Buttons & Variants */}
      <Card>
        <CardHeader>
          <CardTitle>1. Action Buttons & States</CardTitle>
          <CardDescription>Primary, accent, secondary, outline, danger, ghost, loading, and sizes</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary">Primary (Royal Navy)</Button>
            <Button variant="accent">Accent (Vibrant Orange)</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="ghost">Ghost</Button>
            <Button
              variant="primary"
              isLoading={isLoadingBtn}
              onClick={() => {
                setIsLoadingBtn(true);
                setTimeout(() => setIsLoadingBtn(false), 1500);
              }}
            >
              {isLoadingBtn ? 'Processing...' : 'Click to Test Loading'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button size="sm" variant="primary">Small (sm)</Button>
            <Button size="md" variant="primary">Medium (md)</Button>
            <Button size="lg" variant="primary">Large (lg)</Button>
            <Button size="md" variant="outline" leftIcon={<HardHat className="w-4 h-4" />}>
              With Icon
            </Button>
            <Button size="md" variant="primary" disabled>
              Disabled State
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 2. Status Badges */}
      <Card>
        <CardHeader>
          <CardTitle>2. Status Badges & Pills</CardTitle>
          <CardDescription>Visual indicators for project, approval, inspection, and role lifecycles</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status="APPROVED" />
            <StatusBadge status="PENDING" />
            <StatusBadge status="REJECTED" />
            <StatusBadge status="VERIFIED" />
            <StatusBadge status="IN_PROGRESS" />
            <StatusBadge status="PLANNED" />
            <StatusBadge status="ON_HOLD" />
            <StatusBadge status="COMPLETED" />
            <StatusBadge status="RECEIVED" />
            <StatusBadge status="PARTIAL" />
            <StatusBadge status="DAILY" />
            <StatusBadge status="WEEKLY" />
            <StatusBadge status="ADMIN" />
            <StatusBadge status="SITE_ENGINEER" />
          </div>
        </CardContent>
      </Card>

      {/* 3. Form Controls & Validation States */}
      <Card>
        <CardHeader>
          <CardTitle>3. Form Components & Accessible Inputs</CardTitle>
          <CardDescription>Normal, error, disabled, and icon-adorned input fields</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Standard Text Input"
              placeholder="e.g. Project Name"
              helperText="Helper text guidance"
            />
            <Input
              label="Input with Leading Icon"
              placeholder="Search sites..."
              leftIcon={<Search className="w-4 h-4" />}
            />
            <Input
              label="Validation Error State"
              defaultValue="Invalid numerical format"
              error="Expense amount must be a positive number"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Select Dropdown"
              placeholder="Select an option"
              options={[
                { value: '1', label: 'UltraTech Cement 53G' },
                { value: '2', label: 'TMT Steel Fe-550D' },
                { value: '3', label: 'River M-Sand' },
              ]}
            />
            <Input label="Disabled State" value="System Read-Only Value" disabled />
          </div>

          <Textarea
            label="Accessible Textarea"
            placeholder="Enter multi-line site notes, inspection logs, or terms..."
            rows={2}
          />
        </CardContent>
      </Card>

      {/* 4. Alert Banners */}
      <Card>
        <CardHeader>
          <CardTitle>4. Notification & Alert Banners</CardTitle>
          <CardDescription>Dismissible banners for success, warnings, errors, and system info</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <AlertBanner
            type="success"
            title="Payment Verified Successfully"
            message="Cheque settlement #CHQ-9842 of ₹4,50,000 has been verified and posted to the project ledger."
          />
          <AlertBanner
            type="warning"
            title="Budget Utilization Alert"
            message="Emerald Enclave Villa has reached 88% of its allocated material budget limit."
          />
          <AlertBanner
            type="error"
            title="Expense Submission Rejected"
            message="Daily labour wages submission was rejected due to missing worker headcount breakdown."
          />
          <AlertBanner
            type="info"
            title="Scheduled System Backup"
            message="Nightly database point-in-time backup executed successfully with zero data loss."
          />
        </CardContent>
      </Card>

      {/* 5. Confirmation Dialogs & Modals */}
      <Card>
        <CardHeader>
          <CardTitle>5. Modals & Confirmation Dialogs</CardTitle>
          <CardDescription>Standard popups and high-importance action confirmations</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button variant="outline" onClick={() => setIsModalOpen(true)}>
            Open Standard Modal
          </Button>

          <Button variant="danger" onClick={() => setConfirmDialogType('danger')}>
            Open Danger Confirmation
          </Button>

          <Button variant="accent" onClick={() => setConfirmDialogType('warning')}>
            Open Warning Confirmation
          </Button>

          <Button variant="primary" onClick={() => setConfirmDialogType('success')}>
            Open Success Confirmation
          </Button>
        </CardContent>
      </Card>

      {/* 6. Metric Cards & Progress Bars */}
      <Card>
        <CardHeader>
          <CardTitle>6. Financial KPIs & Budget Burn Indicators</CardTitle>
          <CardDescription>Visual summary cards for construction costs and health</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <MetricCard
              title="Allocated Budget"
              value="₹45.00 L"
              subtitle="Emerald Villa Phase 1"
              icon={<Building2 className="w-5 h-5 text-[#184E9C]" />}
            />
            <MetricCard
              title="Actual Burn"
              value="₹28.50 L"
              subtitle="63.3% of budget used"
              trend={{ value: 'Normal', isPositive: true }}
              icon={<Receipt className="w-5 h-5 text-[#F37021]" />}
              accentColor="border-l-[#F37021]"
            />
            <MetricCard
              title="Client Receivable"
              value="₹21.00 L"
              subtitle="Next milestone pending"
              icon={<Shield className="w-5 h-5 text-emerald-600" />}
              accentColor="border-l-emerald-600"
            />
          </div>

          <div className="space-y-3 p-4 bg-slate-50 rounded-lg border border-slate-200">
            <h4 className="text-xs font-semibold text-slate-700 uppercase">
              Budget Thresholds Color Rules
            </h4>
            <BudgetProgressBar allocated={1000000} spent={450000} label="Healthy Spend (< 75%)" />
            <BudgetProgressBar allocated={1000000} spent={820000} label="Cautionary Threshold (75% - 90%)" />
            <BudgetProgressBar allocated={1000000} spent={960000} label="Critical / Overrun (> 90%)" />
          </div>
        </CardContent>
      </Card>

      {/* 7. Empty & Loading States */}
      <Card>
        <CardHeader>
          <CardTitle>7. Empty & Loading States</CardTitle>
          <CardDescription>Placeholders when data is loading or when tables have no records</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <EmptyState
            title="No Pending Expense Submissions"
            description="All daily and weekly field entries from Site Engineers have been approved."
            actionText="+ Record Test Expense"
            onAction={() => alert('Empty state action triggered')}
          />

          <div className="p-4 bg-slate-50 rounded-lg border border-slate-200">
            <p className="text-xs font-semibold text-slate-600 mb-2">Table Skeleton Loading State:</p>
            <TableSkeleton rows={3} />
          </div>
        </CardContent>
      </Card>

      {/* Standard Modal Sample */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Standard Accessible Modal Dialog"
        description="Supports ESC key, outside backdrop click, and full responsive containment"
      >
        <p className="text-sm text-slate-600 leading-relaxed mb-4">
          This dialog is built with accessible ARIA standards, backdrop blur, focus containment, and responsive mobile padding.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setIsModalOpen(false)}>
            Close
          </Button>
          <Button variant="primary" onClick={() => setIsModalOpen(false)}>
            Understood
          </Button>
        </div>
      </Modal>

      {/* Confirmation Dialog Sample */}
      <ConfirmationDialog
        isOpen={confirmDialogType !== null}
        onClose={() => setConfirmDialogType(null)}
        onConfirm={() => {
          alert('Action confirmed in showcase demo');
          setConfirmDialogType(null);
        }}
        title={
          confirmDialogType === 'danger'
            ? 'Confirm Destructive Rejection'
            : confirmDialogType === 'warning'
            ? 'Budget Overrun Notice'
            : confirmDialogType === 'success'
            ? 'Payment Disbursed'
            : 'Information Notice'
        }
        message="This is a live interactive demonstration of the Jyothi Builders confirmation dialog."
        variant={confirmDialogType || 'warning'}
        confirmText="Confirm Action"
      />
    </div>
  );
};
