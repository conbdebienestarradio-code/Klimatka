import "./global.css";

import { Toaster } from "@/components/ui/toaster";
import { createRoot } from "react-dom/client";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import type { AuthIdentity } from "@shared/auth";
import { appFetch, getDemoIdentity, isDemoMode, saveDemoIdentity } from "./lib/demo-api";
import AuthPage from "./pages/Auth";
import CompanyManager from "./pages/CompanyManager";
import PasswordRecovery from "./pages/PasswordRecovery";
import Index, { LaunchScreen } from "./pages/Index";
import PlatformAdminPage from "./pages/PlatformAdmin";
import NotFound from "./pages/NotFound";
import IdleSessionTimeout from "./components/IdleSessionTimeout";

function ProtectedIndex() {
  const demoMode = isDemoMode();
  const [identity, setIdentity] = useState<AuthIdentity | null | undefined>(demoMode ? getDemoIdentity() : undefined);
  const [manageCompanies, setManageCompanies] = useState(false);
  const workspaceScroll = useRef<number | null>(null);
  const openCompanyManager = () => {
    workspaceScroll.current = window.scrollY;
    setManageCompanies(true);
  };
  const updateIdentity = (nextIdentity: AuthIdentity) => {
    if (demoMode) saveDemoIdentity(nextIdentity);
    if (nextIdentity.company?.id !== identity?.company?.id) workspaceScroll.current = null;
    setIdentity(nextIdentity);
  };

  useLayoutEffect(() => {
    if (manageCompanies) window.scrollTo({ top: 0, behavior: "instant" });
    else if (workspaceScroll.current !== null) {
      window.scrollTo({ top: workspaceScroll.current, behavior: "instant" });
      workspaceScroll.current = null;
    }
  }, [manageCompanies]);

  useEffect(() => {
    if (demoMode) return;
    let active = true;
    appFetch("/api/auth/me")
      .then(async (response) => {
        if (!response.ok) return null;
        return await response.json() as AuthIdentity;
      })
      .then((result) => {
        if (active) setIdentity(result);
      })
      .catch(() => {
        if (active) setIdentity(null);
      });
    return () => { active = false; };
  }, [demoMode]);

  if (identity === undefined) return <main className="auth-loading">Comprobando el acceso…</main>;
  if (!identity) return <Navigate to={demoMode ? "/login?demo=1" : "/login"} replace />;
  return (
    <>
      {identity.company && (
        <div hidden={manageCompanies}>
          <Index identity={{ ...identity, company: identity.company }} onIdentityChange={updateIdentity} onManageCompanies={openCompanyManager} demoMode={demoMode} />
        </div>
      )}
      {(!identity.company || manageCompanies) && (
        <CompanyManager identity={identity} onIdentityChange={updateIdentity} onContinue={() => setManageCompanies(false)} />
      )}
    </>
  );
}

const queryClient = new QueryClient();

const App = () => {
  const [introComplete, setIntroComplete] = useState(() =>
    window.location.pathname !== "/" || window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    if (introComplete) return;
    const timeout = window.setTimeout(() => setIntroComplete(true), 5_000);
    return () => window.clearTimeout(timeout);
  }, [introComplete]);

  if (!introComplete) return <LaunchScreen />;

  return (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
                    <Route path="/" element={<ProtectedIndex />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/recover" element={<PasswordRecovery mode="request" />} />
          <Route path="/reset-password" element={<PasswordRecovery mode="reset" />} />
          <Route path="/register/invitation" element={<AuthPage mode="invitation" />} />
          <Route path="/admin" element={<PlatformAdminPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        <IdleSessionTimeout />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
  );
};

createRoot(document.getElementById("root")!).render(<App />);
