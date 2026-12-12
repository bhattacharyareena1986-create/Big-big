import {createRoot} from 'react-dom/client';
import {Capacitor} from '@capacitor/core';
import {CapacitorUpdater} from '@capgo/capacitor-updater';
import App from './App.tsx';
import './index.css';

if (Capacitor.isNativePlatform()) {
  CapacitorUpdater.notifyAppReady().catch(() => {});
}

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.DEV) {
  import('./dev/QuickSourceZipExporter')
    .then(({ mountDevZipExporter }) => mountDevZipExporter())
    .catch(() => {});
}

