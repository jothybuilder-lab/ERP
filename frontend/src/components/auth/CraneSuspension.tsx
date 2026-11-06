import React from 'react';

interface CraneSuspensionProps {
  isLifting: boolean;
  sway: boolean;
}

export const CraneSuspension: React.FC<CraneSuspensionProps> = ({ isLifting, sway }) => {
  return (
    <div className="w-full flex flex-col items-center select-none pointer-events-none">
      {/* 1. HORIZONTAL CRANE JIB ARM AT VERY TOP */}
      <div className="w-full max-w-4xl h-12 relative flex items-center justify-center overflow-hidden">
        {/* Overhead Yellow Jib Truss Beam */}
        <div className="absolute top-2 left-0 right-0 h-4 bg-gradient-to-r from-yellow-600 via-amber-400 to-yellow-500 rounded-sm shadow-md border-b border-amber-700 flex items-center">
          {/* Internal Lattice Cross Bracing Pattern */}
          <div className="w-full h-full opacity-35 bg-[repeating-linear-gradient(45deg,#000_0,#000_2px,transparent_0,transparent_14px)]" />
        </div>

        {/* Top Rail Guide Bar */}
        <div className="absolute top-1 left-0 right-0 h-1 bg-slate-700/80" />

        {/* Jib Stay Cable Angled Above */}
        <div className="absolute -top-3 left-[15%] right-[15%] h-6 border-t-2 border-slate-600/70" />

        {/* 2. THE HOIST TROLLEY (Centered directly above our suspended login board) */}
        <div className="relative z-10 -mt-1 flex flex-col items-center">
          {/* Trolley Wheel Assembly */}
          <div className="flex items-center space-x-6">
            <div className="w-3.5 h-3.5 rounded-full bg-slate-800 border-2 border-slate-600 shadow-sm" />
            <div className="w-3.5 h-3.5 rounded-full bg-slate-800 border-2 border-slate-600 shadow-sm" />
          </div>

          {/* Trolley Main Body (Industrial Yellow with Hazard Warning Markings) */}
          <div className="w-24 h-6 bg-gradient-to-b from-amber-400 to-amber-500 rounded border border-amber-700 shadow-md flex items-center justify-between px-2 -mt-1.5">
            <div className="w-2 h-2 rounded-full bg-red-600 animate-ping" />
            <span className="text-[8px] font-black tracking-widest text-slate-900 uppercase">
              SWL 50T
            </span>
            <div className="w-2 h-2 rounded-full bg-emerald-500" />
          </div>

          {/* Dual Cable Guide Pulleys */}
          <div className="w-16 h-3 bg-slate-800 rounded-b flex justify-between px-2.5 items-center">
            <div className="w-2 h-2 rounded-full bg-slate-400 shadow-inner" />
            <div className="w-2 h-2 rounded-full bg-slate-400 shadow-inner" />
          </div>
        </div>
      </div>

      {/* 3. DUAL VERTICAL HIGH-TENSILE STEEL WINCH CABLES */}
      <div 
        className={`w-full max-w-[360px] sm:max-w-[420px] flex justify-between px-8 sm:px-12 transition-all duration-1000 ease-out ${
          sway ? 'animate-cable-sway' : ''
        }`}
        style={{
          height: isLifting ? '60px' : '44px',
        }}
      >
        {/* Left Cable Assembly */}
        <div className="flex flex-col items-center h-full">
          {/* Braided Steel Cable Line */}
          <div 
            className="w-1 bg-gradient-to-b from-slate-700 via-slate-400 to-slate-800 shadow-[0_0_2px_rgba(0,0,0,0.5)] h-full"
            style={{
              backgroundImage: 'repeating-linear-gradient(0deg, #334155, #334155 3px, #94A3B8 3px, #94A3B8 6px)',
            }}
          />
          {/* Forged Steel Shackle & Hook */}
          <div className="-mt-1 flex flex-col items-center">
            {/* Shackle Body */}
            <div className="w-4 h-5 rounded-t-full border-2 border-slate-700 bg-slate-300 shadow-sm flex items-end justify-center pb-0.5">
              <div className="w-1.5 h-1.5 rounded-full bg-slate-800" />
            </div>
            {/* Swivel Clevis Pin */}
            <div className="w-5 h-1.5 bg-amber-600 rounded-sm shadow-inner" />
          </div>
        </div>

        {/* Right Cable Assembly */}
        <div className="flex flex-col items-center h-full">
          {/* Braided Steel Cable Line */}
          <div 
            className="w-1 bg-gradient-to-b from-slate-700 via-slate-400 to-slate-800 shadow-[0_0_2px_rgba(0,0,0,0.5)] h-full"
            style={{
              backgroundImage: 'repeating-linear-gradient(0deg, #334155, #334155 3px, #94A3B8 3px, #94A3B8 6px)',
            }}
          />
          {/* Forged Steel Shackle & Hook */}
          <div className="-mt-1 flex flex-col items-center">
            {/* Shackle Body */}
            <div className="w-4 h-5 rounded-t-full border-2 border-slate-700 bg-slate-300 shadow-sm flex items-end justify-center pb-0.5">
              <div className="w-1.5 h-1.5 rounded-full bg-slate-800" />
            </div>
            {/* Swivel Clevis Pin */}
            <div className="w-5 h-1.5 bg-amber-600 rounded-sm shadow-inner" />
          </div>
        </div>
      </div>
    </div>
  );
};

