import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Note: CapacitorUpdater.notifyAppReady() is invoked inside App.tsx AFTER React mounts cleanly
// so that a broken OTA bundle rolls back automatically instead of falsely signaling ready pre-mount.
createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.DEV) {
  import('./dev/QuickSourceZipExporter')
    .then(({ mountDevZipExporter }) => mountDevZipExporter())
    .catch(() => {});
}
