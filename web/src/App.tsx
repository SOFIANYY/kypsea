import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./lib/auth.tsx";
import { RealtimeProvider } from "./lib/realtime.tsx";
import { SearchProvider } from "./lib/search.tsx";
import { Layout, RequireAuth } from "./components/Layout.tsx";
import { AccountPage } from "./pages/Account.tsx";
import { BookingsPage } from "./pages/Bookings.tsx";
import { PrivacyPage, TermsPage } from "./pages/Legal.tsx";
import { LoginPage } from "./pages/Login.tsx";
import { MapPage } from "./pages/MapPage.tsx";
import { MessagesPage } from "./pages/Messages.tsx";
import { PaymentReturnPage } from "./pages/PaymentReturn.tsx";
import { OwnerSpotsPage } from "./pages/OwnerSpots.tsx";
import { ProfilePage } from "./pages/Profile.tsx";
import { SpotPage } from "./pages/SpotPage.tsx";
import { RegisterPage } from "./pages/Register.tsx";
import { VerifyEmailPage } from "./pages/VerifyEmail.tsx";
import { ReviewsPage } from "./pages/Reviews.tsx";
import { SettingsPage } from "./pages/Settings.tsx";
import { EditSpotPage } from "./pages/EditSpot.tsx";

export default function App() {
  return (
    <AuthProvider>
      <RealtimeProvider>
        <SearchProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<MapPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/verify-email" element={<VerifyEmailPage />} />
                <Route path="/profile/:id" element={<ProfilePage />} />
                <Route path="/profile/:id/spots" element={<OwnerSpotsPage />} />
                <Route path="/spots/:id" element={<SpotPage />} />
                <Route path="/reviews/:id" element={<ReviewsPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route element={<RequireAuth />}>
                  <Route path="/bookings" element={<BookingsPage />} />
                  <Route path="/pay/return" element={<PaymentReturnPage />} />
                  <Route path="/spots/:id/edit" element={<EditSpotPage />} />
                  <Route path="/messages" element={<MessagesPage />} />
                  <Route path="/messages/:id" element={<MessagesPage />} />
                  <Route path="/account" element={<AccountPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </SearchProvider>
      </RealtimeProvider>
    </AuthProvider>
  );
}
