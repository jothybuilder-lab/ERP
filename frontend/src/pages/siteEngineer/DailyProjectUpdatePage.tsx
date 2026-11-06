import React, { useState, useEffect } from 'react';
import { apiFetch } from '../../utils/apiClient';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Select } from '../../components/common/Select';
import { Textarea } from '../../components/common/Textarea';
import { FileText, CheckCircle2, AlertCircle, Clock, Send } from 'lucide-react';

export const DailyProjectUpdatePage: React.FC = () => {
  const [assignedProjects, setAssignedProjects] = useState<any[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [updatesHistory, setUpdatesHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Form Fields
  const [updateDate, setUpdateDate] = useState(new Date().toISOString().split('T')[0]);
  const [workCompleted, setWorkCompleted] = useState('');
  const [workInProgress, setWorkInProgress] = useState('');
  const [challenges, setChallenges] = useState('');
  const [notes, setNotes] = useState('');

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadProjects = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/api/projects');
      if (res.success && res.data) {
        setAssignedProjects(res.data);
        if (res.data.length > 0) {
          setSelectedProjectId(res.data[0].id);
        }
      }
    } catch {
      // Handled silently
    } finally {
      setLoading(false);
    }
  };

  const loadUpdates = async () => {
    if (!selectedProjectId) return;
    try {
      const res = await apiFetch<any>(`/api/project-updates/${selectedProjectId}`);
      if (res.success && res.data) {
        setUpdatesHistory(res.data);
      }
    } catch {
      // Handled silently
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  useEffect(() => {
    if (selectedProjectId) {
      loadUpdates();
    }
  }, [selectedProjectId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId) {
      alert('Please select an assigned project site.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<any>('/api/project-updates', {
        method: 'POST',
        body: JSON.stringify({
          projectId: selectedProjectId,
          updateDate,
          workCompleted,
          workInProgress,
          challenges: challenges || null,
          notes: notes || null,
        }),
      });

      if (res.success) {
        showToast('Daily progress update logged successfully.');
        setWorkCompleted('');
        setWorkInProgress('');
        setChallenges('');
        setNotes('');
        loadUpdates();
      }
    } catch (err: any) {
      alert(err.message || 'Failed to submit progress update.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-16 max-w-4xl mx-auto">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-xl flex items-center gap-3 border border-slate-700 text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <h1 className="text-xl font-black text-slate-900 flex items-center gap-2.5">
          <FileText className="w-6 h-6 text-indigo-600" />
          Site Daily Progress Log
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Record end-of-day site execution status, tasks completed, work currently in progress, and site bottlenecks.
        </p>
      </div>

      {/* Submission Form */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="bg-slate-50/60 border-b border-slate-100 p-5">
          <CardTitle className="text-sm font-bold text-slate-900">
            Submit Today's Site Progress
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5">
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Assigned Construction Site *
                </label>
                <Select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                >
                  {assignedProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.projectCode}] {p.projectName}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Log Date *</label>
                <Input
                  type="date"
                  required
                  value={updateDate}
                  onChange={(e) => setUpdateDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">
                Work Completed Today *
              </label>
              <Textarea
                rows={3}
                required
                placeholder="e.g. Ground floor column reinforcement completed. Placed 40 bags cement mortar for north boundary wall..."
                value={workCompleted}
                onChange={(e) => setWorkCompleted(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">
                Work Currently in Progress / Next Steps *
              </label>
              <Textarea
                rows={2}
                required
                placeholder="e.g. Shuttering preparation for first floor slab. Electrical conduit laying..."
                value={workInProgress}
                onChange={(e) => setWorkInProgress(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Site Challenges / Delays / Blockers
                </label>
                <Textarea
                  rows={2}
                  placeholder="e.g. Intermittent heavy rainfall delayed concrete pour by 2 hours..."
                  value={challenges}
                  onChange={(e) => setChallenges(e.target.value)}
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Additional Site Observations / Notes
                </label>
                <Textarea
                  rows={2}
                  placeholder="e.g. Cement delivery arrived at 11 AM. 200 bags verified in store..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="primary"
                type="submit"
                disabled={submitting}
                className="bg-indigo-900 hover:bg-indigo-800"
              >
                <Send className="w-4 h-4 mr-1.5" />
                {submitting ? 'Submitting...' : 'Submit Daily Progress Update'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Recent Updates for this Project */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Recent Progress Updates on Selected Site ({updatesHistory.length})
        </h3>

        {updatesHistory.length === 0 ? (
          <div className="bg-white p-8 text-center rounded-2xl border border-slate-200 text-slate-400 text-xs">
            No updates recorded for this project site yet.
          </div>
        ) : (
          updatesHistory.map((upd) => (
            <div
              key={upd.id}
              className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3 text-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="font-bold text-slate-900">
                  {new Date(upd.updateDate).toLocaleDateString('en-IN', {
                    weekday: 'short',
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
                <span className="text-slate-500 font-semibold">
                  By {upd.submittedBy?.fullName || 'Site Engineer'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-100">
                  <span className="font-bold text-emerald-900 block mb-1">âœ“ Completed:</span>
                  <p className="text-slate-700">{upd.workCompleted}</p>
                </div>
                <div className="p-3 bg-blue-50 rounded-xl border border-blue-100">
                  <span className="font-bold text-blue-900 block mb-1">â—¶ In Progress:</span>
                  <p className="text-slate-700">{upd.workInProgress}</p>
                </div>
              </div>

              {(upd.challenges || upd.notes) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  {upd.challenges && (
                    <div className="p-3 bg-amber-50 rounded-xl border border-amber-100">
                      <span className="font-bold text-amber-900 block mb-1">âš  Issues:</span>
                      <p className="text-slate-700">{upd.challenges}</p>
                    </div>
                  )}
                  {upd.notes && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="font-bold text-slate-800 block mb-1">Notes:</span>
                      <p className="text-slate-700">{upd.notes}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
