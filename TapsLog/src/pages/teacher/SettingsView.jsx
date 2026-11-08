/**
 * SettingsView.jsx — Teacher POV: Settings (Sleek White UI)
 * Cleaned: Attendance timing controls removed (managed on-the-fly from the Session Controller dashboard)
 */
import { useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { Settings, Radio, Volume2, LogOut, Save } from 'lucide-react';

export function SettingsView() {
  const clearUser = useAppStore((s) => s.clearUser);
  const addToast = useAppStore((s) => s.addToast);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [baudRate, setBaudRate] = useState('115200');

  const handleSave = (e) => {
    e.preventDefault();
    addToast({ message: 'Hardware preferences saved.', type: 'success' });
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-3xl mx-auto h-full overflow-y-auto">
      {/* Header */}
      <div className="flex items-center gap-2.5 pb-3 border-b border-slate-200">
        <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
          <Settings className="w-4 h-4" />
        </div>
        <div>
          <h1 className="text-base font-bold text-slate-900">System Settings</h1>
          <p className="text-xs text-slate-500">Hardware reader and audio configuration</p>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        {/* Hardware Reader */}
        <div className="card p-4 space-y-3">
          <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-blue-600" /> NFC Hardware Reader
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Connection Mode</label>
              <select className="input-field text-xs py-1.5">
                <option value="web-nfc">Web NFC (Android Chrome)</option>
                <option value="usb-serial">ACR122U / USB Serial Reader</option>
                <option value="virtual">Manual Input / Simulator</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Baud Rate</label>
              <select
                value={baudRate}
                onChange={(e) => setBaudRate(e.target.value)}
                className="input-field text-xs py-1.5"
              >
                <option value="9600">9600 bps</option>
                <option value="115200">115200 bps</option>
              </select>
            </div>
          </div>
        </div>

        {/* Audio */}
        <div className="card p-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Volume2 className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-800">Sound Effects</p>
              <p className="text-[11px] text-slate-400">Play acoustic chime on successful scan</p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(e) => setSoundEnabled(e.target.checked)}
            className="w-4 h-4 text-blue-600 rounded cursor-pointer"
          />
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between pt-2">
          <button type="submit" className="btn-primary text-xs px-5 py-2 bg-blue-700 hover:bg-blue-800">
            <Save className="w-3.5 h-3.5" /> Save Changes
          </button>

          <button
            type="button"
            onClick={clearUser}
            className="btn-danger text-xs px-4 py-2 bg-red-600 hover:bg-red-700 text-white"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </form>
    </div>
  );
}

export default SettingsView;
