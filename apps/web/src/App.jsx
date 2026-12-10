import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext.jsx';
import { ProtectedRoute } from './auth/ProtectedRoute.jsx';
import { StaffLayout } from './components/StaffLayout.jsx';
import { BlotterDetailPage } from './features/blotters/BlotterDetailPage.jsx';
import { BlotterFormPage } from './features/blotters/BlotterFormPage.jsx';
import { AccountsPage } from './features/accounts/AccountsPage.jsx';
import { BarangayPage } from './features/barangay/BarangayPage.jsx';
import { BlottersPage } from './features/blotters/BlottersPage.jsx';
import { LuponMembersPage } from './features/lupon/LuponMembersPage.jsx';
import { ResidentReportDetailPage } from './features/reports/ResidentReportDetailPage.jsx';
import { ResidentReportsPage } from './features/reports/ResidentReportsPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { OverviewPage } from './pages/OverviewPage.jsx';
import { PublicReportPage } from './pages/PublicReportPage.jsx';
import { SuperadminPage } from './features/superadmin/SuperadminPage.jsx';

// Superadmins have no barangay workspace, so their home is the administrators page.
function Home() {
  const { user } = useAuth();
  return user?.role === 'superadmin' ? <Navigate to="/superadmin" replace /> : <OverviewPage />;
}

export default function App() {
  return <Routes>
    <Route path="/report/:slug" element={<PublicReportPage />} />
    <Route path="/login" element={<AuthProvider><LoginPage /></AuthProvider>} />
    <Route path="/" element={<AuthProvider><ProtectedRoute /></AuthProvider>}>
      <Route element={<StaffLayout />}>
        <Route index element={<Home />} />
        <Route path="overview" element={<Home />} />
        <Route path="blotters" element={<BlottersPage />} />
        <Route path="blotters/new" element={<BlotterFormPage />} />
        <Route path="blotters/:id" element={<BlotterDetailPage />} />
        <Route path="blotters/:id/edit" element={<BlotterFormPage />} />
        <Route path="resident-reports" element={<ResidentReportsPage />} />
        <Route path="resident-reports/:id" element={<ResidentReportDetailPage />} />
        <Route path="lupon-members" element={<LuponMembersPage />} />
        <Route path="barangay" element={<BarangayPage />} />
        <Route path="accounts" element={<AccountsPage />} />
        <Route path="superadmin" element={<SuperadminPage />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/login" replace />} />
  </Routes>;
}
