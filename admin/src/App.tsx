import React from 'react';
import { ToastHost } from './components/AppControls';
import { DriverPortalPage } from './pages/DriverPortalPage';
import { MonitorConsolePage } from './pages/MonitorConsolePage';
import { SosTrackPage } from './pages/SosTrackPage';
import { UserPortalPage } from './pages/UserPortalPage';

export function App(): React.JSX.Element {
  const path = window.location.pathname.toLowerCase();
  const page = path.startsWith('/sos/')
    ? <SosTrackPage />
    : path.startsWith('/user') || path.startsWith('/customer')
      ? <UserPortalPage />
      : path === '/' || path.startsWith('/driver')
        ? <DriverPortalPage />
        : <MonitorConsolePage />;

  return (
    <>
      {page}
      <ToastHost />
    </>
  );
}

export default App;
