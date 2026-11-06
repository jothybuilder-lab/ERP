import React from 'react';

export const ConstructionSkyline: React.FC = () => {
  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none select-none z-0">
      {/* 1. SKY GRADIENT BACKGROUND */}
      <div 
        className="absolute inset-0 w-full h-full"
        style={{
          background: 'linear-gradient(180deg, #38BDF8 0%, #7DD3FC 42%, #BAE6FD 68%, #FED7AA 88%, #FDBA74 100%)',
        }}
      />

      {/* 2. GLOWING SUN WITH PULSING RAYS */}
      <div className="absolute top-10 right-14 sm:right-28 md:right-40 w-24 h-24 sm:w-28 sm:h-28">
        {/* Soft Outer Corona Glow */}
        <div className="absolute inset-0 rounded-full bg-amber-300/40 blur-xl animate-pulse" />
        {/* Sun Core */}
        <div className="w-full h-full rounded-full bg-gradient-to-tr from-amber-400 via-yellow-300 to-yellow-100 shadow-[0_0_50px_rgba(251,191,36,0.8)]" />
      </div>

      {/* 3. ANIMATED DRIFTING CLOUDS */}
      {/* Cloud 1 - Top Left */}
      <div 
        className="absolute top-12 left-[-15%] sm:left-[-10%] opacity-90 animate-cloud-drift-slow"
        style={{ animationDuration: '48s' }}
      >
        <svg width="220" height="70" viewBox="0 0 220 70" fill="none">
          <ellipse cx="60" cy="45" rx="50" ry="22" fill="#FFFFFF" />
          <ellipse cx="110" cy="32" rx="45" ry="28" fill="#FFFFFF" />
          <ellipse cx="160" cy="42" rx="48" ry="24" fill="#FFFFFF" />
          <ellipse cx="120" cy="48" rx="75" ry="18" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Cloud 2 - Center High */}
      <div 
        className="absolute top-24 left-[35%] opacity-80 animate-cloud-drift-medium"
        style={{ animationDuration: '65s' }}
      >
        <svg width="180" height="55" viewBox="0 0 180 55" fill="none">
          <ellipse cx="50" cy="35" rx="40" ry="18" fill="#FFFFFF" />
          <ellipse cx="90" cy="25" rx="36" ry="22" fill="#FFFFFF" />
          <ellipse cx="130" cy="33" rx="38" ry="19" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Cloud 3 - Right Upper */}
      <div 
        className="absolute top-8 right-[-10%] opacity-85 animate-cloud-drift-fast"
        style={{ animationDuration: '42s' }}
      >
        <svg width="240" height="75" viewBox="0 0 240 75" fill="none">
          <ellipse cx="65" cy="48" rx="55" ry="24" fill="#FFFFFF" />
          <ellipse cx="120" cy="35" rx="50" ry="30" fill="#FFFFFF" />
          <ellipse cx="175" cy="45" rx="52" ry="26" fill="#FFFFFF" />
        </svg>
      </div>

      {/* 4. SILHOUETTE BIRDS */}
      <div className="absolute top-20 left-[20%] opacity-60">
        <svg width="50" height="24" viewBox="0 0 50 24" fill="none" stroke="#0F172A" strokeWidth="2" strokeLinecap="round">
          <path d="M2 14 Q10 4 18 14 Q26 4 34 14" />
          <path d="M28 8 Q34 2 40 8 Q46 2 48 8" />
        </svg>
      </div>

      {/* 5. FAR SKYLINE BUILDINGS & CONSTRUCTION SCENE (SVG VECTOR) */}
      <div className="absolute bottom-0 left-0 w-full h-[65vh] sm:h-[70vh] flex items-end">
        <svg 
          className="w-full h-full object-cover sm:object-fill" 
          viewBox="0 0 1600 750" 
          preserveAspectRatio="xMidYMax slice" 
          fill="none" 
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* DEFINITIONS FOR GRADIENTS AND PATTERNS */}
          <defs>
            {/* Ground Soil Gradient */}
            <linearGradient id="groundSoil" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#A07248" />
              <stop offset="25%" stopColor="#845936" />
              <stop offset="65%" stopColor="#674124" />
              <stop offset="100%" stopColor="#4A2E19" />
            </linearGradient>

            {/* Asphalt Site Road */}
            <linearGradient id="asphaltRoad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#64748B" />
              <stop offset="100%" stopColor="#334155" />
            </linearGradient>

            {/* Distant Building Gradient 1 */}
            <linearGradient id="bgBuilding1" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#94A3B8" />
              <stop offset="100%" stopColor="#64748B" />
            </linearGradient>

            {/* Midground Building Concrete */}
            <linearGradient id="midBuilding" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#CBD5E1" />
              <stop offset="100%" stopColor="#94A3B8" />
            </linearGradient>

            {/* Under Construction Concrete */}
            <linearGradient id="ucBuilding" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#A8B2C1" />
              <stop offset="100%" stopColor="#7A8799" />
            </linearGradient>

            {/* Safety Netting Pattern */}
            <pattern id="safetyNet" width="10" height="10" patternUnits="userSpaceOnUse">
              <path d="M 0 0 L 10 10 M 10 0 L 0 10" stroke="#0284C7" strokeWidth="0.8" opacity="0.45" />
            </pattern>

            {/* Hazard Stripe Pattern for Barricades */}
            <pattern id="hazardStripe" width="20" height="20" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
              <rect x="0" y="0" width="10" height="20" fill="#F37021" />
              <rect x="10" y="0" width="10" height="20" fill="#FFFFFF" />
            </pattern>

            {/* Crane Yellow Metal Gradient */}
            <linearGradient id="craneYellow" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#EAB308" />
              <stop offset="50%" stopColor="#FACC15" />
              <stop offset="100%" stopColor="#CA8A04" />
            </linearGradient>

            {/* Window Glass Pattern */}
            <pattern id="windowGrid" width="24" height="28" patternUnits="userSpaceOnUse">
              <rect x="3" y="4" width="18" height="20" rx="2" fill="#BAE6FD" stroke="#38BDF8" strokeWidth="1.2" opacity="0.85" />
              <path d="M 5 6 L 15 6" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
            </pattern>
          </defs>

          {/* LAYER A: FAR SILHOUETTE BUILDINGS */}
          <g opacity="0.55">
            {/* Far skyscraper 1 */}
            <rect x="60" y="180" width="120" height="420" fill="url(#bgBuilding1)" rx="2" />
            {/* Far skyscraper 2 */}
            <rect x="220" y="240" width="140" height="360" fill="url(#bgBuilding1)" rx="2" />
            {/* Far building 3 */}
            <rect x="400" y="290" width="110" height="310" fill="url(#bgBuilding1)" rx="2" />
            {/* Far building 4 */}
            <rect x="1100" y="210" width="130" height="390" fill="url(#bgBuilding1)" rx="2" />
            {/* Far skyscraper 5 */}
            <rect x="1270" y="160" width="150" height="440" fill="url(#bgBuilding1)" rx="2" />
            {/* Far skyscraper 6 */}
            <rect x="1450" y="250" width="120" height="350" fill="url(#bgBuilding1)" rx="2" />
          </g>

          {/* LAYER B: MID-GROUND BUILDINGS UNDER CONSTRUCTION */}
          {/* Building Left 1 (With Scaffolding & Windows) */}
          <g id="building-left-1">
            <rect x="40" y="220" width="160" height="400" fill="url(#ucBuilding)" stroke="#475569" strokeWidth="2" />
            {/* Window Grid */}
            <rect x="40" y="260" width="160" height="360" fill="url(#windowGrid)" />
            {/* Rooftop Rebar Rods jutting up */}
            {[50, 70, 90, 110, 130, 150, 170, 190].map((rx, idx) => (
              <line key={idx} x1={rx} y1="220" x2={rx} y2="195" stroke="#E2E8F0" strokeWidth="2.5" />
            ))}
            {/* Scaffold Frame on side */}
            <line x1="30" y1="230" x2="30" y2="600" stroke="#64748B" strokeWidth="3" />
            <line x1="30" y1="280" x2="40" y2="280" stroke="#64748B" strokeWidth="2" />
            <line x1="30" y1="360" x2="40" y2="360" stroke="#64748B" strokeWidth="2" />
            <line x1="30" y1="440" x2="40" y2="440" stroke="#64748B" strokeWidth="2" />
            {/* Blue Safety Netting on top section */}
            <rect x="40" y="220" width="160" height="60" fill="url(#safetyNet)" />
          </g>

          {/* Building Left 2 (Tall High-Rise) */}
          <g id="building-left-2">
            <rect x="230" y="170" width="145" height="450" fill="url(#midBuilding)" stroke="#334155" strokeWidth="2" />
            {/* Rooftop water tank / elevator penthouse */}
            <rect x="250" y="145" width="50" height="25" fill="#64748B" rx="1" />
            {/* Window Matrix */}
            <rect x="235" y="180" width="135" height="430" fill="url(#windowGrid)" />
          </g>

          {/* Building Center-Left (Short Under-Construction Block) */}
          <g id="building-mid-left">
            <rect x="410" y="320" width="130" height="300" fill="url(#ucBuilding)" stroke="#475569" strokeWidth="2" />
            <rect x="415" y="335" width="120" height="280" fill="url(#windowGrid)" />
            {/* Rooftop Columns */}
            {[430, 460, 490, 520].map((cx, idx) => (
              <g key={idx}>
                <rect x={cx - 5} y="300" width="10" height="20" fill="#94A3B8" />
                <line x1={cx} y1="300" x2={cx} y2="285" stroke="#E2E8F0" strokeWidth="2" />
              </g>
            ))}
          </g>

          {/* Building Center-Right (Behind Login Board Horizon) */}
          <g id="building-mid-center">
            <rect x="620" y="280" width="140" height="340" fill="url(#ucBuilding)" stroke="#475569" strokeWidth="2" />
            <rect x="625" y="295" width="130" height="320" fill="url(#windowGrid)" />
            {/* Top Floor Concrete Pour Formwork */}
            <rect x="618" y="270" width="144" height="12" fill="#EAB308" stroke="#CA8A04" strokeWidth="1" />
            <line x1="640" y1="270" x2="640" y2="250" stroke="#F1F5F9" strokeWidth="2" />
            <line x1="680" y1="270" x2="680" y2="250" stroke="#F1F5F9" strokeWidth="2" />
            <line x1="720" y1="270" x2="720" y2="250" stroke="#F1F5F9" strokeWidth="2" />
          </g>

          {/* Building Right 1 (Mid-rise with Safety Tarps) */}
          <g id="building-right-1">
            <rect x="850" y="330" width="120" height="290" fill="url(#midBuilding)" stroke="#475569" strokeWidth="2" />
            <rect x="855" y="345" width="110" height="270" fill="url(#windowGrid)" />
            {/* Blue Safety Netting Band */}
            <rect x="850" y="380" width="120" height="50" fill="url(#safetyNet)" />
          </g>

          {/* Building Right 2 (Tall High-Rise) */}
          <g id="building-right-2">
            <rect x="1000" y="190" width="150" height="430" fill="url(#ucBuilding)" stroke="#334155" strokeWidth="2" />
            <rect x="1005" y="210" width="140" height="410" fill="url(#windowGrid)" />
            {/* Steel Beams on top */}
            <line x1="1020" y1="190" x2="1020" y2="160" stroke="#E2E8F0" strokeWidth="2.5" />
            <line x1="1075" y1="190" x2="1075" y2="160" stroke="#E2E8F0" strokeWidth="2.5" />
            <line x1="1130" y1="190" x2="1130" y2="160" stroke="#E2E8F0" strokeWidth="2.5" />
            <line x1="1010" y1="165" x2="1140" y2="165" stroke="#E2E8F0" strokeWidth="2.5" />
          </g>

          {/* LAYER C: TOWER CRANES IN SKYLINE */}
          {/* 1. TOWER CRANE LEFT (Yellow Lattice Tower & Jib Arm) */}
          <g id="tower-crane-left">
            {/* Vertical Mast Column */}
            <rect x="330" y="140" width="12" height="460" fill="url(#craneYellow)" stroke="#854D0E" strokeWidth="1.5" />
            {/* Diagonal lattice struts */}
            {[150, 180, 210, 240, 270, 300, 330, 360, 390, 420, 450, 480, 510, 540, 570].map((ly, idx) => (
              <line key={idx} x1="330" y1={ly} x2="342" y2={ly + 30} stroke="#854D0E" strokeWidth="1.5" />
            ))}
            {/* Operator Cabin */}
            <rect x="318" y="125" width="22" height="20" rx="3" fill="#0284C7" stroke="#0F172A" strokeWidth="1.5" />
            <rect x="320" y="127" width="14" height="12" rx="1" fill="#BAE6FD" />
            {/* Rotating Mast Head & Apex */}
            <polygon points="336,75 330,125 342,125" fill="url(#craneYellow)" stroke="#854D0E" strokeWidth="1.5" />
            {/* Red Aviation Warning Beacon on Apex */}
            <circle cx="336" cy="73" r="3.5" fill="#EF4444" className="animate-ping" style={{ animationDuration: '2s' }} />
            <circle cx="336" cy="73" r="2.5" fill="#DC2626" />

            {/* Horizontal Counter-Jib (Left side) */}
            <line x1="336" y1="115" x2="220" y2="115" stroke="#EAB308" strokeWidth="5" strokeLinecap="round" />
            {/* Concrete Counterweights */}
            <rect x="230" y="118" width="30" height="20" fill="#64748B" stroke="#334155" strokeWidth="1.5" rx="1" />
            {/* Stay Cable to Counter-Jib */}
            <line x1="336" y1="75" x2="225" y2="115" stroke="#475569" strokeWidth="1.5" />

            {/* Long Horizontal Working Jib Arm (Extending rightward across sky) */}
            <line x1="336" y1="115" x2="680" y2="115" stroke="#EAB308" strokeWidth="5" strokeLinecap="round" />
            <line x1="336" y1="120" x2="680" y2="120" stroke="#CA8A04" strokeWidth="2" />
            {/* Jib Lattice Cross Bracing */}
            {[360, 400, 440, 480, 520, 560, 600, 640].map((jx, idx) => (
              <line key={idx} x1={jx} y1="115" x2={jx + 25} y2="120" stroke="#854D0E" strokeWidth="1" />
            ))}
            {/* Stay Cable to Front Jib */}
            <line x1="336" y1="75" x2="520" y2="115" stroke="#475569" strokeWidth="1.5" />
            <line x1="336" y1="75" x2="650" y2="115" stroke="#475569" strokeWidth="1.5" />

            {/* Trolley on Jib */}
            <rect x="490" y="120" width="18" height="8" rx="2" fill="#1E293B" />
            {/* Vertical Hoist Cable */}
            <line x1="499" y1="128" x2="499" y2="230" stroke="#334155" strokeWidth="1.5" />
            {/* Hook Block & Small Concrete Bucket */}
            <circle cx="499" cy="233" r="4" fill="#EAB308" stroke="#713F12" strokeWidth="1" />
            <rect x="492" y="238" width="14" height="12" fill="#F37021" rx="1" />
          </g>

          {/* 2. TOWER CRANE RIGHT (Yellow High-Rise Construction Crane) */}
          <g id="tower-crane-right">
            {/* Vertical Mast */}
            <rect x="1180" y="110" width="12" height="500" fill="url(#craneYellow)" stroke="#854D0E" strokeWidth="1.5" />
            {[120, 150, 180, 210, 240, 270, 300, 330, 360, 390, 420, 450, 480, 510, 540, 570].map((ry, idx) => (
              <line key={idx} x1="1180" y1={ry} x2="1192" y2={ry + 30} stroke="#854D0E" strokeWidth="1.5" />
            ))}
            {/* Cabin */}
            <rect x="1168" y="95" width="22" height="20" rx="3" fill="#0284C7" stroke="#0F172A" strokeWidth="1.5" />
            {/* Apex */}
            <polygon points="1186,45 1180,95 1192,95" fill="url(#craneYellow)" stroke="#854D0E" strokeWidth="1.5" />
            <circle cx="1186" cy="43" r="2.5" fill="#DC2626" />

            {/* Jib Arm Extending Leftwards over Center */}
            <line x1="1186" y1="85" x2="880" y2="85" stroke="#EAB308" strokeWidth="5" strokeLinecap="round" />
            {/* Stay Cable */}
            <line x1="1186" y1="45" x2="1020" y2="85" stroke="#475569" strokeWidth="1.5" />

            {/* Counter-Jib Extending Rightwards */}
            <line x1="1186" y1="85" x2="1280" y2="85" stroke="#EAB308" strokeWidth="5" strokeLinecap="round" />
            <rect x="1250" y="88" width="26" height="18" fill="#64748B" rx="1" />
            <line x1="1186" y1="45" x2="1275" y2="85" stroke="#475569" strokeWidth="1.5" />

            {/* Trolley & Hoist Cable */}
            <rect x="990" y="90" width="16" height="7" rx="1" fill="#1E293B" />
            <line x1="998" y1="97" x2="998" y2="185" stroke="#334155" strokeWidth="1.5" />
            <circle cx="998" cy="188" r="4" fill="#EAB308" />
          </g>

          {/* 3. TELESCOPIC MOBILE CRANE (As featured prominently in the reference video!) */}
          <g id="mobile-crawler-crane" transform="translate(640, 390)">
            {/* Yellow Chassis & Cab */}
            <rect x="0" y="150" width="90" height="30" rx="4" fill="url(#craneYellow)" stroke="#854D0E" strokeWidth="1.5" />
            {/* Heavy Rubber Wheels */}
            <circle cx="15" cy="180" r="14" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
            <circle cx="15" cy="180" r="6" fill="#94A3B8" />
            <circle cx="45" cy="180" r="14" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
            <circle cx="45" cy="180" r="6" fill="#94A3B8" />
            <circle cx="75" cy="180" r="14" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
            <circle cx="75" cy="180" r="6" fill="#94A3B8" />

            {/* Rotating Turntable */}
            <rect x="40" y="135" width="40" height="15" rx="3" fill="#CA8A04" stroke="#713F12" strokeWidth="1.5" />
            <rect x="60" y="125" width="22" height="18" rx="2" fill="#0284C7" stroke="#0F172A" strokeWidth="1" />

            {/* Angled Telescopic Crane Boom Arm (Yellow with black hazard stripes) */}
            <g transform="rotate(-58, 50, 140)">
              {/* Hydraulic Cylinder */}
              <rect x="45" y="100" width="8" height="30" rx="3" fill="#94A3B8" stroke="#475569" strokeWidth="1" />
              {/* Main Boom Section 1 */}
              <rect x="42" y="-120" width="16" height="230" rx="2" fill="url(#craneYellow)" stroke="#713F12" strokeWidth="1.5" />
              {/* Inner Telescopic Section 2 */}
              <rect x="45" y="-220" width="10" height="110" rx="1" fill="#E2E8F0" stroke="#64748B" strokeWidth="1" />
              {/* Boom Tip Pulley Head */}
              <circle cx="50" cy="-225" r="7" fill="#854D0E" />
              {/* Winch Cable descending */}
              <line x1="50" y1="-225" x2="50" y2="40" stroke="#334155" strokeWidth="1.5" />
              {/* Heavy Crane Hook */}
              <path d="M 47,40 L 53,40 L 50,50 Z" fill="#EAB308" />
            </g>
          </g>

          {/* 4. GROUND LEVEL CONSTRUCTION SITE (Brown Dirt Berms & Road) */}
          {/* Upper Dirt Horizon */}
          <path 
            d="M 0 570 Q 300 550, 600 565 T 1200 555 T 1600 565 L 1600 750 L 0 750 Z" 
            fill="url(#groundSoil)" 
          />

          {/* Asphalt Service Road Layer */}
          <path 
            d="M 0 630 Q 400 620, 800 635 T 1600 625 L 1600 750 L 0 750 Z" 
            fill="url(#asphaltRoad)" 
            opacity="0.9"
          />

          {/* Road White Center Dashes */}
          <line x1="50" y1="690" x2="160" y2="690" stroke="#FFFFFF" strokeWidth="4" strokeDasharray="25 20" opacity="0.6" />
          <line x1="260" y1="690" x2="500" y2="690" stroke="#FFFFFF" strokeWidth="4" strokeDasharray="25 20" opacity="0.6" />
          <line x1="1100" y1="690" x2="1550" y2="690" stroke="#FFFFFF" strokeWidth="4" strokeDasharray="25 20" opacity="0.6" />

          {/* CONSTRUCTION EQUIPMENT & VEHICLES ON GROUND */}
          {/* Heavy Dump Truck (Left) */}
          <g id="dump-truck" transform="translate(60, 520)">
            {/* Truck Cab */}
            <rect x="0" y="25" width="35" height="30" rx="3" fill="#F37021" stroke="#C2410C" strokeWidth="1.5" />
            <rect x="5" y="30" width="18" height="12" rx="1" fill="#BAE6FD" />
            {/* Dump Bed (Tilted slightly) */}
            <polygon points="32,15 105,15 95,55 35,55" fill="#EAB308" stroke="#CA8A04" strokeWidth="1.5" />
            {/* Dirt/Gravel Load in bed */}
            <path d="M 40,15 Q 65,5 95,15 Z" fill="#78350F" />
            {/* Wheels */}
            <circle cx="20" cy="55" r="9" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
            <circle cx="70" cy="55" r="9" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
            <circle cx="90" cy="55" r="9" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
          </g>

          {/* Excavator (Far Left) */}
          <g id="excavator" transform="translate(180, 535)">
            {/* Track base */}
            <rect x="0" y="30" width="60" height="15" rx="7" fill="#334155" stroke="#0F172A" strokeWidth="1.5" />
            {/* Cab */}
            <rect x="15" y="10" width="30" height="22" rx="3" fill="#EAB308" stroke="#713F12" strokeWidth="1.5" />
            <rect x="25" y="14" width="16" height="12" fill="#BAE6FD" />
            {/* Digging Arm */}
            <line x1="42" y1="18" x2="65" y2="2" stroke="#CA8A04" strokeWidth="4" strokeLinecap="round" />
            <line x1="65" y1="2" x2="80" y2="25" stroke="#CA8A04" strokeWidth="4" strokeLinecap="round" />
            {/* Bucket */}
            <polygon points="80,25 90,20 85,35" fill="#475569" stroke="#1E293B" strokeWidth="1" />
          </g>

          {/* Cement Mixer Truck (Right) */}
          <g id="mixer-truck" transform="translate(1220, 525)">
            {/* Truck Cab */}
            <rect x="90" y="25" width="35" height="30" rx="3" fill="#0284C7" stroke="#0369A1" strokeWidth="1.5" />
            <rect x="100" y="30" width="18" height="12" rx="1" fill="#BAE6FD" />
            {/* Rotating Drum */}
            <ellipse cx="48" cy="28" rx="40" ry="18" transform="rotate(-15, 48, 28)" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="1.5" />
            <line x1="20" y1="20" x2="70" y2="35" stroke="#0284C7" strokeWidth="2.5" />
            {/* Wheels */}
            <circle cx="25" cy="55" r="9" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
            <circle cx="45" cy="55" r="9" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
            <circle cx="110" cy="55" r="9" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
          </g>

          {/* SITE SAFETY PERIMETER FENCES & TRAFFIC CONES */}
          {/* Continuous Safety Fence Wire */}
          <line x1="0" y1="585" x2="1600" y2="585" stroke="#E2E8F0" strokeWidth="2" strokeDasharray="8 6" opacity="0.6" />
          <line x1="0" y1="600" x2="1600" y2="600" stroke="#CBD5E1" strokeWidth="1.5" strokeDasharray="6 4" opacity="0.5" />

          {/* Safety Barricades with Hazard Stripes */}
          <g id="barricade-left" transform="translate(290, 565)">
            <rect x="0" y="10" width="70" height="20" fill="url(#hazardStripe)" stroke="#1E293B" strokeWidth="1.5" rx="2" />
            <line x1="10" y1="30" x2="6" y2="50" stroke="#334155" strokeWidth="3" />
            <line x1="60" y1="30" x2="64" y2="50" stroke="#334155" strokeWidth="3" />
          </g>

          <g id="barricade-right" transform="translate(1080, 565)">
            <rect x="0" y="10" width="70" height="20" fill="url(#hazardStripe)" stroke="#1E293B" strokeWidth="1.5" rx="2" />
            <line x1="10" y1="30" x2="6" y2="50" stroke="#334155" strokeWidth="3" />
            <line x1="60" y1="30" x2="64" y2="50" stroke="#334155" strokeWidth="3" />
          </g>

          {/* 3D Illustrated Traffic Cones */}
          {[120, 240, 390, 520, 1020, 1170, 1340, 1480].map((coneX, idx) => (
            <g key={idx} transform={`translate(${coneX}, 575)`}>
              {/* Base Plate */}
              <ellipse cx="12" cy="24" rx="14" ry="4" fill="#EA580C" stroke="#9A3412" strokeWidth="1" />
              {/* Orange Cone Body */}
              <polygon points="12,2 4,23 20,23" fill="#F97316" stroke="#C2410C" strokeWidth="1" />
              {/* Reflective White Safety Bands */}
              <polygon points="12,9 8,16 16,16" fill="#FFFFFF" opacity="0.95" />
              <polygon points="12,5 10,9 14,9" fill="#FFFFFF" opacity="0.95" />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
};

