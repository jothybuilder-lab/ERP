import React, { useState } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { useEngineersQuery, useProjectsQuery, invalidateCache } from '../../hooks/useQueries';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { Input } from '../../components/common/Input';
import { ResetEngineerPasswordModal, ChangeAdminPasswordModal } from '../../components/admin/PasswordModals';
import { useAuth } from '../../context/AuthContext';
import {
  UserCheck,
  Plus,
  Mail,
  Phone,
  Building2,
  CheckCircle2,
  XCircle,
  Edit,
  Shield,
  Search,
  UserX,
  KeyRound,
} from 'lucide-react';

export const SiteEngineersPage: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const { logout } = useAuth();
  const [passwordTarget, setPasswordTarget] = useState<any | null>(null);
  const [isAdminPasswordOpen, setIsAdminPasswordOpen] = useState(false);

  // TanStack Query: Load-Once & Smart Cache
  const { data: engineers = [], isLoading: isEngineersLoading } = useEngineersQuery();
  const { data: projects = [], isLoading: isProjectsLoading } = useProjectsQuery();
  const loading = (isEngineersLoading || isProjectsLoading) && engineers.length === 0;

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedEngineer, setSelectedEngineer] = useState<any | null>(null);

  // Form states
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const handleCreateEngineer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<any>('/api/engineers', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          phone: phone || null,
          password,
          assignedProjectIds: selectedProjectIds,
        }),
      });

      if (res.success) {
        showToast(`Site Engineer ${fullName} registered successfully.`);
        setIsCreateModalOpen(false);
        setFullName('');
        setEmail('');
        setPhone('');
        setPassword('');
        setSelectedProjectIds([]);
        await invalidateCache.afterEngineerChange();
      }
    } catch (err: any) {
      alert(err.message || 'Failed to create site engineer.');
    }
  };

  const handleUpdateEngineer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEngineer) return;

    try {
      const res = await apiFetch<any>(`/api/engineers/${selectedEngineer.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName,
          email,
          phone: phone || null,
          password: password ? password : undefined,
          assignedProjectIds: selectedProjectIds,
        }),
      });

      if (res.success) {
        showToast('Site Engineer profile updated.');
        setIsEditModalOpen(false);
        await invalidateCache.afterEngineerChange();
      }
    } catch (err: any) {
      alert(err.message || 'Failed to update engineer profile.');
    }
  };

  const handleToggleStatus = async (eng: any) => {
    const confirmChange = window.confirm(
      `Are you sure you want to ${eng.isActive ? 'deactivate' : 'activate'} ${eng.fullName}'s access?`
    );
    if (!confirmChange) return;

    try {
      const res = await apiFetch<any>(`/api/engineers/${eng.id}/status`, {
        method: 'PATCH',
      });
      if (res.success) {
        showToast(`Engineer is now ${eng.isActive ? 'deactivated' : 'activated'}.`);
        await invalidateCache.afterEngineerChange();
      }
    } catch (err: any) {
      alert(err.message || 'Action failed.');
    }
  };

  const openEditModal = (eng: any) => {
    setSelectedEngineer(eng);
    setFullName(eng.fullName);
    setEmail(eng.email);
    setPhone(eng.phone || '');
    setPassword('');
    setSelectedProjectIds((eng.assignedProjects || []).map((p: any) => p.id));
    setIsEditModalOpen(true);
  };

  const filteredEngineers = engineers.filter((e) => {
    const q = searchQuery.toLowerCase();
    return (
      e.fullName.toLowerCase().includes(q) ||
      e.email.toLowerCase().includes(q) ||
      (e.phone && e.phone.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6 pb-16">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-3 border border-slate-700 text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2.5">
            <UserCheck className="w-6 h-6 text-indigo-600" />
            Site Engineers & Field Staff Management
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Provision site engineer accounts, assign construction sites, and manage role-based field access.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setIsAdminPasswordOpen(true)}
          className="font-bold border-slate-300 text-slate-700"
        >
          <KeyRound className="w-4 h-4 mr-1.5" /> Change Admin Password
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setFullName('');
            setEmail('');
            setPhone('');
            setPassword('');
            setSelectedProjectIds([]);
            setIsCreateModalOpen(true);
          }}
          className="bg-indigo-900 hover:bg-indigo-800"
        >
          <Plus className="w-4 h-4 mr-1.5" /> Provision New Engineer
        </Button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-2.5">
        <Search className="w-4 h-4 text-slate-400 ml-2" />
        <input
          type="text"
          placeholder="Search engineers by name, email, or mobile..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full text-xs outline-none bg-transparent"
        />
      </div>

      {/* Engineers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-3 bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-400">
            <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Loading engineer accounts...
          </div>
        ) : filteredEngineers.length === 0 ? (
          <div className="col-span-3 bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-400">
            <UserX className="w-10 h-10 mx-auto mb-2 text-slate-300" />
            <p className="text-sm font-semibold text-slate-800">No site engineers found.</p>
          </div>
        ) : (
          filteredEngineers.map((eng) => (
            <div
              key={eng.id}
              className={`p-5 bg-white rounded-2xl border shadow-xs flex flex-col justify-between space-y-4 transition-all ${
                eng.isActive ? 'border-slate-200 hover:border-indigo-300' : 'border-slate-200 bg-slate-50/60 opacity-80'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-900 font-bold text-sm">
                      {eng.fullName.charAt(0)}
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-slate-900">{eng.fullName}</h3>
                      <span className="text-[10px] text-slate-400 font-semibold">SITE ENGINEER</span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      eng.isActive
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {eng.isActive ? 'Active' : 'Deactivated'}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{eng.email}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{eng.phone || 'No phone recorded'}</span>
                  </div>
                </div>

                {/* Assigned Projects */}
                <div className="pt-2 border-t border-slate-100">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Assigned Construction Sites ({eng.assignedProjects?.length || 0}):
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {(eng.assignedProjects || []).length === 0 ? (
                      <span className="text-xs text-slate-400 italic">No project sites assigned</span>
                    ) : (
                      eng.assignedProjects.map((p: any) => (
                        <span
                          key={p.id}
                          className="px-2 py-0.5 bg-indigo-50 text-indigo-900 border border-indigo-200 rounded text-[10px] font-bold font-mono"
                          title={p.projectName}
                        >
                          {p.projectCode}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-y-2 pt-3 border-t border-slate-100">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openEditModal(eng)}
                  className="text-xs font-bold border-slate-200 text-slate-700"
                >
                  <Edit className="w-3 h-3 mr-1" /> Edit & Assign
                </Button>
                <button
                  type="button"
                  onClick={() => setPasswordTarget(eng)}
                  className="text-xs font-bold px-2.5 py-1.5 rounded-lg text-indigo-800 hover:bg-indigo-50 transition-colors inline-flex items-center gap-1 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                  aria-label={`Change password for ${eng.fullName}`}
                >
                  <KeyRound className="w-3 h-3" /> Change Password
                </button>
                <button
                  onClick={() => handleToggleStatus(eng)}
                  className={`text-xs font-bold px-2.5 py-1.5 rounded-lg transition-colors ${
                    eng.isActive
                      ? 'text-rose-600 hover:bg-rose-50'
                      : 'text-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  {eng.isActive ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create Modal */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title="Provision Site Engineer Account"
      >
        <form onSubmit={handleCreateEngineer} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-700 font-bold mb-1">Full Name *</label>
            <Input
              type="text"
              required
              placeholder="e.g. R. Rajesh"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Email Address *</label>
              <Input
                type="email"
                required
                placeholder="rajesh.site@jothybuilder.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Mobile Number</label>
              <Input
                type="text"
                placeholder="+91 98401 22334"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Login Password *</label>
            <Input
              type="password"
              required
              placeholder="At least 12 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">
              Assign Construction Sites
            </label>
            <div className="max-h-36 overflow-y-auto p-2 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              {projects.map((p) => (
                <label key={p.id} className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedProjectIds.includes(p.id)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedProjectIds([...selectedProjectIds, p.id]);
                      } else {
                        setSelectedProjectIds(selectedProjectIds.filter((id) => id !== p.id));
                      }
                    }}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span className="text-slate-800 font-medium">
                    <strong className="font-mono text-slate-500 mr-1">[{p.projectCode}]</strong>
                    {p.projectName}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
              Register Engineer
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title="Edit Site Engineer Profile"
      >
        <form onSubmit={handleUpdateEngineer} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-700 font-bold mb-1">Full Name *</label>
            <Input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Email Address *</label>
              <Input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-slate-700 font-bold mb-1">Mobile Number</label>
              <Input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">
              Reset Password (leave empty to keep current; min 12 characters)
            </label>
            <Input
              type="password"
              autoComplete="new-password"
              placeholder="Enter new password if updating"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">
              Assigned Construction Sites
            </label>
            <div className="max-h-36 overflow-y-auto p-2 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
              {projects.map((p) => (
                <label key={p.id} className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedProjectIds.includes(p.id)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedProjectIds([...selectedProjectIds, p.id]);
                      } else {
                        setSelectedProjectIds(selectedProjectIds.filter((id) => id !== p.id));
                      }
                    }}
                    className="rounded text-indigo-600 focus:ring-0"
                  />
                  <span className="text-slate-800 font-medium">
                    <strong className="font-mono text-slate-500 mr-1">[{p.projectCode}]</strong>
                    {p.projectName}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setIsEditModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" className="bg-indigo-900 hover:bg-indigo-800">
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      <ResetEngineerPasswordModal
        engineer={passwordTarget}
        onClose={() => setPasswordTarget(null)}
        onSuccess={showToast}
      />
      <ChangeAdminPasswordModal
        isOpen={isAdminPasswordOpen}
        onClose={() => setIsAdminPasswordOpen(false)}
        onChanged={() => {
          setIsAdminPasswordOpen(false);
          logout();
        }}
      />
    </div>
  );
};

