import { Component, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

// กันหน้าใดหน้าหนึ่ง throw แล้วจอขาวทั้งแอป → โชว์ fallback + ปุ่มลองใหม่
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[ErrorBoundary]', error); }

  render() {
    if (this.state.error) {
      return (
        <div className="grid min-h-[60vh] place-items-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
            <AlertTriangle size={40} className="mx-auto text-red-500" />
            <h2 className="mt-2 text-lg font-bold">มีข้อผิดพลาดในหน้านี้</h2>
            <p className="mt-1 break-words text-sm text-neutral-500">{this.state.error.message}</p>
            <div className="mt-4 flex gap-2">
              <button onClick={() => this.setState({ error: null })} className="flex-1 rounded-lg border py-2 text-sm">ลองใหม่</button>
              <button onClick={() => window.location.reload()} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white">
                <RotateCw size={14} /> โหลดหน้าใหม่
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
