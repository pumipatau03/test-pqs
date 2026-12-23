import type { ReactNode } from 'react';
import mun from '@/assets/mun.jpg';

// สุ่มสร้าง Particle ละอองแสงและใบไม้ประกายสีเขียว-ทองลอยขึ้นฉากหลัง
const PARTICLES = Array.from({ length: 18 }).map((_, i) => ({
  id: i,
  left: `${(i * 5.8 + 2) % 97}%`,
  size: `${(i % 4) * 3 + 3}px`,
  duration: `${9 + (i % 5) * 3}s`,
  delay: `${(i * 0.9) % 6}s`,
  bg: i % 3 === 0 ? 'bg-amber-300/70 shadow-[0_0_10px_rgba(252,211,77,0.7)]' : 'bg-emerald-400/70 shadow-[0_0_12px_rgba(52,211,153,0.7)]',
}));

export default function AuthShell({ children, maxW = 'max-w-5xl' }: { children: ReactNode; maxW?: string }) {
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden p-4 sm:p-6 lg:p-8 bg-slate-950">
      {/* 1. รูปภาพไร่มันสำปะหลัง Ken Burns Motion เผยความสดชื่น */}
      <div
        className="anim-kenburns absolute inset-0 bg-cover bg-center blur-[3px] opacity-60 scale-110"
        style={{ backgroundImage: `url(${mun})` }}
      />
      
      {/* 2. Sunlight & Agricultural Emerald Vignette */}
      <div className="absolute inset-0 bg-gradient-to-br from-slate-950/90 via-emerald-950/75 to-slate-950/90 pointer-events-none" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-emerald-500/20 via-transparent to-transparent pointer-events-none" />

      {/* 3. GIS Grid Pattern Floating Lightly */}
      <div
        className="absolute inset-0 opacity-15 pointer-events-none bg-[linear-gradient(to_right,#10b981_1px,transparent_1px),linear-gradient(to_bottom,#10b981_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_50%,#000_70%,transparent_100%)]"
      />

      {/* 4. Aurora Ring วงแสงออร่าหมุนวน */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[50rem] w-[50rem] pointer-events-none">
        <div className="anim-aurora h-full w-full rounded-full bg-gradient-to-tr from-emerald-600/30 via-teal-500/20 to-amber-400/20 blur-3xl opacity-80" />
      </div>

      {/* 5. Dynamic Floating Orbs */}
      <div className="anim-blob-1 pointer-events-none absolute -left-28 -top-28 h-[30rem] w-[30rem] rounded-full bg-emerald-500/35 blur-3xl" />
      <div className="anim-blob-2 pointer-events-none absolute -bottom-32 -right-24 h-[34rem] w-[34rem] rounded-full bg-teal-600/30 blur-3xl" />
      <div className="anim-blob-3 pointer-events-none absolute top-1/3 right-1/4 h-96 w-96 rounded-full bg-amber-400/25 blur-3xl" />

      {/* 6. Glowing Agricultural Particles */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {PARTICLES.map((p) => (
          <div
            key={p.id}
            className={`anim-particle absolute rounded-full ${p.bg}`}
            style={{
              left: p.left,
              width: p.size,
              height: p.size,
              animationDuration: p.duration,
              animationDelay: p.delay,
            }}
          />
        ))}
      </div>

      {/* 7. กล่องกระจก Ultra Premium Frosted Glass Container */}
      <div className={`anim-card-in relative z-10 w-full ${maxW} overflow-hidden rounded-3xl border border-white/85 bg-white/95 p-6 sm:p-8 lg:p-10 shadow-[0_25px_80px_-15px_rgba(5,150,105,0.35)] backdrop-blur-3xl`}>
        {/* แถบ PQS Laser Accent ด้านบนสุด */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#1b1b8f] via-emerald-500 to-[#d11f26]" />
        {children}

        {/* Corporate Footer Tag */}
        <div className="mt-6 pt-4 border-t border-slate-200/60 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            <span>PQS Enterprise Platform · Premier Quality Starch Public Company Limited</span>
          </div>
          <span>Secure Corporate Portal v2.4</span>
        </div>
      </div>
    </main>
  );
}




