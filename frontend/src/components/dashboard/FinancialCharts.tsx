import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import { getProjectXAxisProps } from '../../utils/financeLabels';
import { ChevronRight, HardHat } from 'lucide-react';

const EXPENSE_COLORS: Record<string, string> = {
  TRANSPORT: '#3B82F6',
  FUEL: '#F59E0B',
  FOOD: '#10B981',
  MISCELLANEOUS: '#8B5CF6',
  MATERIAL: '#EC4899',
  LABOUR: '#F97316',
  EQUIPMENT: '#6366F1',
  UTILITIES: '#14B8A6',
  TILES: '#0EA5E9',
  OTHER: '#64748B',
};

const MATERIAL_COLORS: Record<string, string> = {
  Cement: '#475569',    // Slate / Concrete grey
  Sand: '#D97706',      // Amber / Sand gold
  Steel: '#2563EB',     // Blue / Industrial steel
  Bricks: '#DC2626',    // Brick Red
  Gravel: '#78716C',    // Stone grey
  Tiles: '#059669',     // Emerald / Tile
  Paint: '#E11D48',     // Rose / Paint
  Electrical: '#F59E0B',// Electrical amber/yellow
  Plumbing: '#0284C7',  // Water pipe cyan/blue
  Flooring: '#10B981',  // Green / Flooring
  Other: '#8B5CF6',     // Purple
};

export interface BudgetComparisonItem {
  projectCode: string;
  projectName: string;
  budget: number;
  expenditure: number;
  collection: number;
}

export interface ExpenseCategoryItem {
  category: string;
  amount: number;
  count?: number;
  percentage: number;
}

export interface MaterialCategoryItem {
  category: string;
  totalCost: number;
  totalQuantity?: number;
  percentage: number;
  itemsCount?: number;
}

export interface LabourCostItem {
  tradeType: string;
  totalWage: number;
  workerCount: number;
  percentage: number;
}

// 1. Budget vs Expenditure vs Client Collection Chart
export const BudgetComparisonChart: React.FC<{
  data?: BudgetComparisonItem[];
}> = ({ data = [] }) => {
  const chartData = data.length > 0 ? data.map(item => ({
    name: item.projectName || item.projectCode,
    fullName: item.projectName,
    budgetLakhs: Number((item.budget / 100000).toFixed(2)),
    spentLakhs: Number((item.expenditure / 100000).toFixed(2)),
    collectedLakhs: Number((item.collection / 100000).toFixed(2)),
  })) : [
    { name: 'Green Meadows Villa', fullName: 'Green Meadows Villa', budgetLakhs: 85.0, spentLakhs: 38.2, collectedLakhs: 45.0 },
    { name: 'Skyline Commercial', fullName: 'Skyline Commercial', budgetLakhs: 120.0, spentLakhs: 84.5, collectedLakhs: 70.0 },
    { name: 'Palm Grove Residency', fullName: 'Palm Grove Residency', budgetLakhs: 60.0, spentLakhs: 14.8, collectedLakhs: 20.0 },
  ];

  return (
    <Card className="h-full flex flex-col">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Project Financial Comparison (₹ in Lakhs)</CardTitle>
            <CardDescription>Approved Budget vs. Actual Expenditure vs. Client Collections</CardDescription>
          </div>
          <span className="text-xs bg-slate-100 text-slate-700 font-medium px-2.5 py-1 rounded-full border border-slate-200">
            Per-Project Tracking
          </span>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-[340px]">
        <ResponsiveContainer width="100%" height={320}>
          <BarChart data={chartData} margin={{ top: 20, right: 20, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis {...getProjectXAxisProps(chartData.length)} axisLine={false} />
            <YAxis tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} unit="L" />
            <Tooltip
              formatter={(val: any, name: any) => [`₹${val} Lakhs`, name]}
              labelFormatter={(label: any, payload: any) => {
                const item = payload?.[0]?.payload;
                return item?.fullName || label;
              }}
              contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
            />
            <Legend wrapperStyle={{ paddingTop: '12px' }} />
            <Bar dataKey="budgetLakhs" name="Allocated Budget" fill="#184E9C" radius={[4, 4, 0, 0]} />
            <Bar dataKey="spentLakhs" name="Actual Incurred Spend" fill="#F37021" radius={[4, 4, 0, 0]} />
            <Bar dataKey="collectedLakhs" name="Client Payments Received" fill="#10B981" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
};

// 2. Expense Category Breakdown Chart with Drilldown
export const ExpenseBreakdownChart: React.FC<{
  data?: ExpenseCategoryItem[];
  onSelectCategory?: (category: string) => void;
}> = ({ data = [], onSelectCategory }) => {
  const chartData = data.length > 0 ? data.map(item => ({
    name: item.category,
    value: item.amount,
    percentage: item.percentage,
    color: EXPENSE_COLORS[item.category] || '#64748B',
  })) : [
    { name: 'MATERIAL', value: 3500000, percentage: 48, color: EXPENSE_COLORS.MATERIAL },
    { name: 'LABOUR', value: 2200000, percentage: 30, color: EXPENSE_COLORS.LABOUR },
    { name: 'TRANSPORT', value: 580000, percentage: 8, color: EXPENSE_COLORS.TRANSPORT },
    { name: 'FUEL', value: 420000, percentage: 6, color: EXPENSE_COLORS.FUEL },
    { name: 'FOOD', value: 280000, percentage: 4, color: EXPENSE_COLORS.FOOD },
    { name: 'MISCELLANEOUS', value: 320000, percentage: 4, color: EXPENSE_COLORS.MISCELLANEOUS },
  ];

  return (
    <Card className="h-full flex flex-col">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Expense Category Distribution</CardTitle>
            <CardDescription>Click any category to inspect site receipts & items</CardDescription>
          </div>
          <span className="text-[11px] text-[#184E9C] bg-blue-50 px-2 py-0.5 rounded font-medium border border-blue-200">
            Click to Filter
          </span>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-[320px] flex flex-col items-center justify-between">
        <ResponsiveContainer width="100%" height={200}>
          <PieChart>
            <Pie
              data={chartData}
              cx="50%"
              cy="50%"
              innerRadius={50}
              outerRadius={80}
              minAngle={chartData.length > 1 ? 6 : 0}
              paddingAngle={3}
              dataKey="value"
              onClick={(entry: any) => {
                if (entry && entry.name && onSelectCategory) {
                  onSelectCategory(entry.name);
                }
              }}
              className="cursor-pointer"
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(val: any) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Expenditure']}
              contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0' }}
            />
          </PieChart>
        </ResponsiveContainer>

        {/* Clickable Legend List */}
        <div className="grid grid-cols-2 gap-2 text-xs w-full pt-3 border-t border-slate-100">
          {chartData.map((item) => (
            <button
              key={item.name}
              type="button"
              onClick={() => onSelectCategory && onSelectCategory(item.name)}
              className="flex items-center justify-between p-1.5 rounded hover:bg-slate-100 transition-colors text-left group"
            >
              <div className="flex items-center gap-2 truncate">
                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                <span className="text-slate-700 font-medium truncate">{item.name}</span>
              </div>
              <span className="text-slate-500 font-semibold group-hover:text-[#184E9C] flex-shrink-0">
                {item.percentage}%
              </span>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};

// 3. Material Category Breakdown Chart with Drilldown (Cement, Sand, Steel, Bricks, etc.)
export const MaterialCategoryChart: React.FC<{
  data?: MaterialCategoryItem[];
  onSelectCategory?: (category: string) => void;
}> = ({ data = [], onSelectCategory }) => {
  const chartData = data.length > 0 ? data.map(item => ({
    name: item.category,
    cost: item.totalCost,
    percentage: item.percentage,
    itemsCount: item.itemsCount || 0,
    color: MATERIAL_COLORS[item.category] || '#64748B',
  })) : [
    { name: 'Steel', cost: 1850000, percentage: 38, itemsCount: 14, color: MATERIAL_COLORS.Steel },
    { name: 'Cement', cost: 1420000, percentage: 29, itemsCount: 22, color: MATERIAL_COLORS.Cement },
    { name: 'Bricks', cost: 680000, percentage: 14, itemsCount: 9, color: MATERIAL_COLORS.Bricks },
    { name: 'Sand', cost: 420000, percentage: 9, itemsCount: 8, color: MATERIAL_COLORS.Sand },
    { name: 'Flooring', cost: 240000, percentage: 5, itemsCount: 4, color: MATERIAL_COLORS.Flooring },
    { name: 'Electrical', cost: 150000, percentage: 3, itemsCount: 5, color: MATERIAL_COLORS.Electrical },
    { name: 'Plumbing', cost: 100000, percentage: 2, itemsCount: 3, color: MATERIAL_COLORS.Plumbing },
  ];

  const totalCost = chartData.reduce((acc, curr) => acc + curr.cost, 0);

  return (
    <Card className="h-full flex flex-col">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Materials Category Cost Breakdown</CardTitle>
            <CardDescription>Click any construction material category for granular site logs</CardDescription>
          </div>
          <span className="text-xs font-semibold text-slate-800 bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-1 rounded-full">
            Total: ₹{totalCost.toLocaleString('en-IN')}
          </span>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-[320px] flex flex-col items-center justify-between">
        <ResponsiveContainer width="100%" height={200}>
          <PieChart>
            <Pie
              data={chartData}
              cx="50%"
              cy="50%"
              innerRadius={50}
              outerRadius={80}
              minAngle={chartData.length > 1 ? 6 : 0}
              paddingAngle={2}
              dataKey="cost"
              onClick={(entry: any) => {
                if (entry && entry.name && onSelectCategory) {
                  onSelectCategory(entry.name);
                }
              }}
              className="cursor-pointer"
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-mat-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(val: any) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Material Cost']}
              contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0' }}
            />
          </PieChart>
        </ResponsiveContainer>

        {/* Detailed Material Category Breakdown List */}
        <div className="grid grid-cols-2 gap-2 text-xs w-full pt-3 border-t border-slate-100">
          {chartData.map((item) => (
            <button
              key={item.name}
              type="button"
              onClick={() => onSelectCategory && onSelectCategory(item.name)}
              className="flex items-center justify-between p-2 rounded-lg border border-slate-100 bg-slate-50/50 hover:bg-blue-50/60 hover:border-blue-200 transition-all text-left group"
            >
              <div className="flex items-center gap-2 truncate">
                <span className="w-3 h-3 rounded-md flex-shrink-0" style={{ backgroundColor: item.color }} />
                <div>
                  <p className="font-semibold text-slate-800 truncate group-hover:text-[#184E9C]">{item.name}</p>
                  <p className="text-[10px] text-slate-500">₹{item.cost.toLocaleString('en-IN')}</p>
                </div>
              </div>
              <div className="text-right flex items-center gap-1">
                <span className="font-bold text-slate-700 text-xs">{item.percentage}%</span>
                <ChevronRight className="w-3 h-3 text-slate-400 group-hover:text-[#184E9C]" />
              </div>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};

// 4. Labour Cost Distribution Chart
export const LabourCostChart: React.FC<{
  data?: LabourCostItem[];
}> = ({ data = [] }) => {
  const chartData = data.length > 0 ? data.map(item => ({
    name: item.tradeType,
    wages: item.totalWage,
    workers: item.workerCount,
  })) : [
    { name: 'Mason', wages: 320000, workers: 45 },
    { name: 'Carpenter', wages: 210000, workers: 28 },
    { name: 'Bar Bender', wages: 180000, workers: 24 },
    { name: 'Electrician', wages: 120000, workers: 14 },
    { name: 'Plumber', wages: 95000, workers: 12 },
    { name: 'Helper', wages: 160000, workers: 50 },
  ];

  return (
    <Card className="h-full flex flex-col">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Labour Cost by Trade / Craft</CardTitle>
            <CardDescription>Disbursed wages and deployment across mason, carpenter, bar bender, etc.</CardDescription>
          </div>
          <span className="text-xs bg-orange-50 text-orange-800 font-medium px-2.5 py-1 rounded-full border border-orange-200 flex items-center gap-1">
            <HardHat className="w-3.5 h-3.5" /> Site Labour
          </span>
        </div>
      </CardHeader>
      <CardContent className="flex-1 min-h-[300px]">
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={chartData} margin={{ top: 15, right: 20, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="name" tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} />
            <YAxis tick={{ fill: '#64748B', fontSize: 12 }} axisLine={false} />
            <Tooltip
              formatter={(val: any, name: any) => [
                name === 'wages' ? `₹${Number(val).toLocaleString('en-IN')}` : val,
                name === 'wages' ? 'Total Wage Cost' : 'Workers Deployed'
              ]}
              contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0' }}
            />
            <Bar dataKey="wages" name="Total Wages (₹)" fill="#F97316" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
};
