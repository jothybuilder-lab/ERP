import React from 'react';

interface ReferenceConstructionSceneProps {
  boardPosition: 'ground' | 'lifting' | 'settled';
}

export const ReferenceConstructionScene: React.FC<ReferenceConstructionSceneProps> = () => {
  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden select-none pointer-events-none">
      {/* 1. BRIGHT BLUE SKY BACKGROUND (Exact match to reference video) */}
      <div 
        className="absolute inset-0 w-full h-full"
        style={{
          background: 'linear-gradient(180deg, #27A6D8 0%, #31B2E6 55%, #4BC1EE 85%, #76D0F2 100%)',
        }}
      />

      {/* 2. GLOWING ROUND YELLOW SUN (Top right corner as in video) */}
      <div className="absolute top-8 right-12 sm:right-28 md:right-36 w-20 h-20 sm:w-24 sm:h-24">
        {/* Outer soft yellow glow corona */}
        <div className="absolute inset-[-12px] rounded-full bg-yellow-300/35 blur-lg" />
        {/* Radiant yellow sun body */}
        <div className="w-full h-full rounded-full bg-yellow-400 shadow-[0_0_40px_rgba(250,204,21,0.9)]" />
      </div>

      {/* 3. WHITE CARTOON DRIFTING CLOUDS (Flat-bottom pill clouds from video) */}
      {/* Cloud Left */}
      <div className="absolute top-16 left-[-10%] sm:left-[5%] opacity-90 animate-cloud-drift-slow">
        <svg width="170" height="48" viewBox="0 0 170 48" fill="none">
          <ellipse cx="85" cy="24" rx="80" ry="16" fill="#FFFFFF" />
          <ellipse cx="65" cy="18" rx="45" ry="18" fill="#FFFFFF" />
          <ellipse cx="110" cy="20" rx="40" ry="16" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Cloud Center */}
      <div className="absolute top-28 left-[38%] opacity-85 animate-cloud-drift-medium">
        <svg width="140" height="42" viewBox="0 0 140 42" fill="none">
          <ellipse cx="70" cy="21" rx="65" ry="14" fill="#FFFFFF" />
          <ellipse cx="55" cy="16" rx="35" ry="15" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Cloud Right */}
      <div className="absolute top-12 right-[18%] opacity-90 animate-cloud-drift-fast">
        <svg width="190" height="52" viewBox="0 0 190 52" fill="none">
          <ellipse cx="95" cy="26" rx="90" ry="17" fill="#FFFFFF" />
          <ellipse cx="75" cy="18" rx="55" ry="20" fill="#FFFFFF" />
          <ellipse cx="125" cy="22" rx="45" ry="18" fill="#FFFFFF" />
        </svg>
      </div>

      {/* 4. MAIN ILLUSTRATED CONSTRUCTION SKYLINE (SVG Vector matching the video scene) */}
      <div className="absolute bottom-0 left-0 w-full h-[85%] flex items-end">
        <svg
          className="w-full h-full object-cover"
          viewBox="0 0 1400 600"
          preserveAspectRatio="xMidYMax slice"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            {/* Ground Soil Brown */}
            <linearGradient id="refGround" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8C6347" />
              <stop offset="40%" stopColor="#755037" />
              <stop offset="100%" stopColor="#5E3F29" />
            </linearGradient>

            {/* Building Colors */}
            <linearGradient id="bldgBlueGrey" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8397A8" />
              <stop offset="100%" stopColor="#6C8091" />
            </linearGradient>

            <linearGradient id="bldgSlate" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#758899" />
              <stop offset="100%" stopColor="#5D7080" />
            </linearGradient>

            <linearGradient id="bldgLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#94A7B8" />
              <stop offset="100%" stopColor="#7C8F9F" />
            </linearGradient>

            {/* Window Pattern: Cyan-Blue Lit Windows with frames */}
            <pattern id="refWindows" width="22" height="24" patternUnits="userSpaceOnUse">
              <rect x="3" y="3" width="16" height="17" rx="1.5" fill="#8CE1F7" stroke="#4DA4C4" strokeWidth="1" />
              <line x1="11" y1="3" x2="11" y2="20" stroke="#4DA4C4" strokeWidth="0.8" />
              <line x1="3" y1="11" x2="19" y2="11" stroke="#4DA4C4" strokeWidth="0.8" />
            </pattern>
          </defs>

          {/* ================= BUILDINGS IN BACKGROUND ================= */}
          {/* Building 1 (Leftmost with scaffold frames) */}
          <g id="ref-bldg-1">
            <rect x="20" y="210" width="150" height="290" fill="url(#bldgBlueGrey)" stroke="#4E6272" strokeWidth="1.5" />
            <rect x="25" y="240" width="140" height="255" fill="url(#refWindows)" />
            {/* Rooftop Rebar Rods */}
            {[35, 55, 75, 95, 115, 135, 155].map((rx, i) => (
              <line key={i} x1={rx} y1="210" x2={rx} y2="185" stroke="#CBD5E1" strokeWidth="2.5" />
            ))}
            {/* Scaffolding on left edge */}
            <line x1="12" y1="220" x2="12" y2="500" stroke="#64748B" strokeWidth="2.5" />
            <line x1="12" y1="260" x2="20" y2="260" stroke="#64748B" strokeWidth="2" />
            <line x1="12" y1="330" x2="20" y2="330" stroke="#64748B" strokeWidth="2" />
            <line x1="12" y1="400" x2="20" y2="400" stroke="#64748B" strokeWidth="2" />
          </g>

          {/* Building 2 (Tall High-Rise Left with Yellow Tower Crane) */}
          <g id="ref-bldg-2">
            <rect x="200" y="160" width="135" height="340" fill="url(#bldgSlate)" stroke="#475A6A" strokeWidth="1.5" />
            <rect x="205" y="190" width="125" height="305" fill="url(#refWindows)" />
            {/* Rooftop elevator mechanical penthouse */}
            <rect x="220" y="140" width="45" height="20" fill="#475A6A" rx="1" />
          </g>

          {/* Yellow Tower Crane on Building 2 (As in Video) */}
          <g id="crane-tower-left">
            {/* Vertical Yellow Mast */}
            <rect x="270" y="100" width="10" height="60" fill="#EAB308" stroke="#854D0E" strokeWidth="1" />
            {/* Red Operator Cabin */}
            <rect x="262" y="88" width="16" height="14" fill="#DC2626" rx="2" />
            <rect x="264" y="90" width="8" height="8" fill="#BAE6FD" />
            {/* Tower Head Apex */}
            <polygon points="275,55 270,88 280,88" fill="#EAB308" stroke="#854D0E" strokeWidth="1" />
            {/* Long Horizontal Jib extending Left over Building 1 */}
            <line x1="275" y1="75" x2="50" y2="75" stroke="#EAB308" strokeWidth="4" strokeLinecap="round" />
            {/* Cable Stay to Jib */}
            <line x1="275" y1="55" x2="120" y2="75" stroke="#334155" strokeWidth="1.2" />
            {/* Counter Jib extending Right */}
            <line x1="275" y1="75" x2="350" y2="75" stroke="#EAB308" strokeWidth="4" strokeLinecap="round" />
            <rect x="330" y="78" width="18" height="12" fill="#64748B" rx="1" />
            <line x1="275" y1="55" x2="340" y2="75" stroke="#334155" strokeWidth="1.2" />
            {/* Hoist Trolley & Cable */}
            <rect x="150" y="77" width="12" height="6" fill="#1E293B" rx="1" />
            <line x1="156" y1="83" x2="156" y2="150" stroke="#334155" strokeWidth="1.5" />
            <rect x="151" y="150" width="10" height="9" fill="#F37021" rx="1" />
          </g>

          {/* Building 3 (Mid-Left Grey Apartment Block) */}
          <g id="ref-bldg-3">
            <rect x="360" y="240" width="115" height="260" fill="url(#bldgLight)" stroke="#536676" strokeWidth="1.5" />
            <rect x="365" y="260" width="105" height="235" fill="url(#refWindows)" />
          </g>

          {/* Building 4 (Center Under-Construction Structure) */}
          <g id="ref-bldg-4">
            <rect x="520" y="200" width="120" height="300" fill="url(#bldgBlueGrey)" stroke="#475A6A" strokeWidth="1.5" />
            <rect x="525" y="225" width="110" height="270" fill="url(#refWindows)" />
            {/* Top Floor Columns */}
            <line x1="535" y1="200" x2="535" y2="175" stroke="#CBD5E1" strokeWidth="2.5" />
            <line x1="570" y1="200" x2="570" y2="175" stroke="#CBD5E1" strokeWidth="2.5" />
            <line x1="605" y1="200" x2="605" y2="175" stroke="#CBD5E1" strokeWidth="2.5" />
          </g>

          {/* Building 5 (Right-Center High-Rise with Yellow Tower Crane) */}
          <g id="ref-bldg-5">
            <rect x="670" y="180" width="125" height="320" fill="url(#bldgSlate)" stroke="#475A6A" strokeWidth="1.5" />
            <rect x="675" y="210" width="115" height="285" fill="url(#refWindows)" />
          </g>

          {/* Yellow Tower Crane on Right Building */}
          <g id="crane-tower-right">
            {/* Vertical Yellow Mast */}
            <rect x="735" y="115" width="10" height="65" fill="#EAB308" stroke="#854D0E" strokeWidth="1" />
            {/* Cabin */}
            <rect x="728" y="103" width="16" height="14" fill="#DC2626" rx="2" />
            <polygon points="740,75 735,103 745,103" fill="#EAB308" stroke="#854D0E" strokeWidth="1" />
            {/* Horizontal Jib Arm extending Right */}
            <line x1="740" y1="92" x2="980" y2="92" stroke="#EAB308" strokeWidth="4" strokeLinecap="round" />
            <line x1="740" y1="75" x2="880" y2="92" stroke="#334155" strokeWidth="1.2" />
            {/* Counter Jib extending Left */}
            <line x1="740" y1="92" x2="660" y2="92" stroke="#EAB308" strokeWidth="4" strokeLinecap="round" />
            <rect x="670" y="95" width="18" height="12" fill="#64748B" rx="1" />
            <line x1="740" y1="75" x2="675" y2="92" stroke="#334155" strokeWidth="1.2" />
            {/* Hoist Cable */}
            <rect x="830" y="94" width="12" height="6" fill="#1E293B" rx="1" />
            <line x1="836" y1="100" x2="836" y2="165" stroke="#334155" strokeWidth="1.5" />
            <rect x="831" y="165" width="10" height="9" fill="#F37021" rx="1" />
          </g>

          {/* Building 6 (Rightmost High-Rise) */}
          <g id="ref-bldg-6">
            <rect x="840" y="220" width="150" height="280" fill="url(#bldgLight)" stroke="#475A6A" strokeWidth="1.5" />
            <rect x="845" y="245" width="140" height="250" fill="url(#refWindows)" />
          </g>

          {/* ================= GROUND LEVEL ================= */}
          {/* Flat Brown Construction Dirt Ground Strip */}
          <rect x="0" y="470" width="1400" height="130" fill="url(#refGround)" />

          {/* Darker Earth Rim Layer */}
          <rect x="0" y="468" width="1400" height="4" fill="#533722" />

          {/* Perimeter Safety Fence Line */}
          <line x1="0" y1="465" x2="1400" y2="465" stroke="#D1D5DB" strokeWidth="1.2" strokeDasharray="6 4" opacity="0.6" />

          {/* Construction Machinery on Left (Small Dump Truck & Loader from video) */}
          <g id="ground-truck-left" transform="translate(60, 435)">
            {/* Yellow Loader Body */}
            <rect x="0" y="16" width="30" height="20" rx="3" fill="#EAB308" stroke="#854D0E" strokeWidth="1" />
            <rect x="5" y="20" width="14" height="9" fill="#BAE6FD" />
            {/* Digging Bucket */}
            <polygon points="-8,30 2,24 2,36 -4,36" fill="#475569" />
            {/* Wheels */}
            <circle cx="8" cy="36" r="6" fill="#1E293B" stroke="#0F172A" strokeWidth="1.5" />
            <circle cx="22" cy="36" r="6" fill="#1E293B" stroke="#0F172A" strokeWidth="1.5" />
          </g>

          <g id="ground-truck-2" transform="translate(105, 438)">
            {/* Small Dump Truck */}
            <rect x="0" y="15" width="32" height="18" fill="#F37021" rx="2" />
            <circle cx="7" cy="33" r="5" fill="#1E293B" />
            <circle cx="25" cy="33" r="5" fill="#1E293B" />
          </g>

          {/* Orange Traffic Cones (Accents across ground perimeter) */}
          {[160, 310, 480, 890, 1020, 1160, 1280].map((cx, i) => (
            <g key={i} transform={`translate(${cx}, 460)`}>
              <ellipse cx="7" cy="14" rx="7" ry="2.5" fill="#C2410C" />
              <polygon points="7,2 2,13 12,13" fill="#EA580C" />
              <polygon points="7,6 4,10 10,10" fill="#FFFFFF" opacity="0.9" />
            </g>
          ))}

          {/* ================= THE MAIN CENTRAL MOBILE CRANE ================= */}
          {/* As featured in the video right behind/beside the wooden board! */}
          <g id="central-mobile-crane" transform="translate(470, 360)">
            {/* Crawler Base Tracks */}
            <rect x="0" y="90" width="70" height="20" rx="9" fill="#1E293B" stroke="#0F172A" strokeWidth="1.5" />
            <circle cx="12" cy="100" r="6" fill="#64748B" />
            <circle cx="35" cy="100" r="6" fill="#64748B" />
            <circle cx="58" cy="100" r="6" fill="#64748B" />

            {/* Crane Cab Body */}
            <rect x="15" y="65" width="45" height="28" rx="4" fill="#EAB308" stroke="#854D0E" strokeWidth="1.5" />
            <rect x="35" y="70" width="18" height="15" rx="2" fill="#BAE6FD" stroke="#0F172A" strokeWidth="1" />

            {/* Long Angled Telescopic Boom Arm extending upward toward center */}
            <g transform="rotate(-62, 28, 75)">
              <rect x="24" y="-120" width="14" height="200" rx="2" fill="#FACC15" stroke="#854D0E" strokeWidth="1.5" />
              <rect x="26" y="-200" width="10" height="90" rx="1" fill="#E2E8F0" stroke="#64748B" strokeWidth="1" />
              {/* Pulley at Boom Tip */}
              <circle cx="31" cy="-205" r="7" fill="#854D0E" />
              <circle cx="31" cy="-205" r="3" fill="#FACC15" />
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
};

