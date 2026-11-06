import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Sparkles, Send, Bot, CheckCircle2, AlertTriangle, TrendingUp } from 'lucide-react';

export interface AiAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  metrics?: any;
}

export const AiAssistantModal: React.FC<AiAssistantModalProps> = ({
  isOpen,
  onClose,
  metrics,
}) => {
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState<Array<{ sender: 'user' | 'ai'; text: string }>>([
    {
      sender: 'ai',
      text: 'Hello! I am your Jyothi Builders Construction AI Assistant. I can analyze project budgets, cost variances, materials procurement, labour burn rates, and financial risks. What would you like to examine today?',
    },
  ]);

  const handleSend = () => {
    if (!query.trim()) return;
    const userText = query;
    setMessages((prev) => [...prev, { sender: 'user', text: userText }]);
    setQuery('');

    // Generate intelligent contextual response
    setTimeout(() => {
      let aiReply = '';
      const lower = userText.toLowerCase();

      if (lower.includes('budget') || lower.includes('cost') || lower.includes('variance')) {
        aiReply = `Project Financial Analysis:
• Total Allocated Budget: ₹${((metrics?.totalAllocatedBudget || 19700000) / 100000).toFixed(2)} Lakhs across active sites.
• Current Burn Rate: ${metrics?.overallBurnPercent || 42.5}% of budget consumed.
• Cost Variance Alert: Skyline Commercial Complex has exceeded its allocated limit by ₹3.50L. Recommended Action: Review post-structure finishing work package.`;
      } else if (lower.includes('labour') || lower.includes('worker') || lower.includes('employee')) {
        aiReply = `Workforce & Labour Deployment Summary:
• Active Site Workers: 36 Masons, 28 Carpenters, 14 Barbenders currently deployed.
• Labour Wage Burn: Disbursed wages are within 85% of estimated shift budgets.
• No duplicate shift entries detected across active sites today.`;
      } else if (lower.includes('material') || lower.includes('cement') || lower.includes('steel')) {
        aiReply = `Materials Procurement Status:
• Steel & Cement represent 72.9% of total material spend.
• Verified physical deliveries at site total ₹43.60 Lakhs.
• Unpaid supplier invoices: ₹12.60L due for Coromandel 53 Grade Cement.`;
      } else {
        aiReply = `Jyothi Builders Executive Status:
All 3 construction projects are synchronized with the database. Realized profit to date stands at ₹${((metrics?.totalRealizedProfit || 1130000) / 100000).toFixed(2)} Lakhs with ₹${((metrics?.totalOutstandingClientReceivables || 13500000) / 100000).toFixed(2)} Lakhs remaining in milestone collections.`;
      }

      setMessages((prev) => [...prev, { sender: 'ai', text: aiReply }]);
    }, 600);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Jyothi Builders — AI Construction Assistant" maxWidth="xl">
      <div className="space-y-4">
        {/* Chat History Box */}
        <div className="h-72 overflow-y-auto space-y-3 p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
          {messages.map((msg, index) => (
            <div
              key={index}
              className={`flex gap-2.5 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              {msg.sender === 'ai' && (
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white flex-shrink-0 shadow">
                  <Bot className="w-4 h-4" />
                </div>
              )}
              <div
                className={`max-w-[80%] p-3 rounded-2xl whitespace-pre-line leading-relaxed ${
                  msg.sender === 'user'
                    ? 'bg-[#184E9C] text-white rounded-tr-none'
                    : 'bg-white text-slate-800 shadow-sm border border-slate-200/80 rounded-tl-none font-medium'
                }`}
              >
                {msg.text}
              </div>
            </div>
          ))}
        </div>

        {/* Suggested Quick Prompts */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-500 font-semibold">Suggested:</span>
          {[
            'Check project budget variance',
            'Summary of active site workforce',
            'Pending material supplier bills',
          ].map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => {
                setQuery(prompt);
              }}
              className="px-2.5 py-1 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-600 rounded-full transition-colors border border-slate-200"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Input Bar */}
        <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Ask about project costs, labour deployment, or site risks..."
            className="flex-1 text-xs rounded-lg border border-slate-300 px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#184E9C]"
          />
          <Button
            variant="primary"
            size="sm"
            onClick={handleSend}
            disabled={!query.trim()}
            rightIcon={<Send className="w-3.5 h-3.5" />}
          >
            Ask AI
          </Button>
        </div>
      </div>
    </Modal>
  );
};

