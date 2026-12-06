import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import RequireAuth from './components/RequireAuth.jsx';
import Home from './pages/Home.jsx';
import Services from './pages/Services.jsx';
import Booking from './pages/Booking.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Account from './pages/Account.jsx';
import Owner from './pages/Owner.jsx';
import SuperAdmin from './pages/SuperAdmin.jsx';
import Salons from './pages/Salons.jsx';
import SalonDetail from './pages/SalonDetail.jsx';
import Install from './pages/Install.jsx';
import Setup from './pages/Setup.jsx';
import DatabaseSetup from './pages/DatabaseSetup.jsx';
import NotFound from './pages/NotFound.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="services" element={<Services />} />
        <Route path="salons" element={<Salons />} />
        <Route path="salons/:salonId" element={<SalonDetail />} />
        <Route path="book" element={<Booking />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route
          path="account"
          element={
            <RequireAuth>
              <Account />
            </RequireAuth>
          }
        />
        {/* Salon owner dashboard (owner or assigned backup owner). */}
        <Route
          path="owner"
          element={
            <RequireAuth>
              <Owner />
            </RequireAuth>
          }
        />
        {/* Platform Super Admin dashboard; the page itself enforces the role. */}
        <Route
          path="admin"
          element={
            <RequireAuth>
              <SuperAdmin />
            </RequireAuth>
          }
        />
        <Route path="install" element={<Install />} />
        <Route path="setup" element={<Setup />} />
        <Route path="setup/database" element={<DatabaseSetup />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
