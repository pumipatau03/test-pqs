import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="grid min-h-[70vh] place-items-center p-6">
      <div className="text-center">
        <Compass size={48} className="mx-auto text-neutral-300" />
        <h1 className="mt-3 text-3xl font-extrabold text-neutral-800">404</h1>
        <p className="mt-1 text-sm text-neutral-500">ไม่พบหน้านี้</p>
        <Link to="/" className="mt-4 inline-block rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white">กลับหน้ารวม</Link>
      </div>
    </main>
  );
}
