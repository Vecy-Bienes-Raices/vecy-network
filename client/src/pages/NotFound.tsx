import { Button } from "@/components/ui/button";
import { AlertCircle, Home } from "lucide-react";
import { useLocation } from "wouter";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import NetworkBackground from "@/components/NetworkBackground";

export default function NotFound() {
  const [, setLocation] = useLocation();

  const handleGoHome = () => {
    setLocation("/");
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-transparent relative overflow-x-clip">
      <NetworkBackground />
      <Navbar />
      <main className="relative z-10 flex-1 flex items-center justify-center p-4 pt-28 pb-16">
        <div className="card-float w-full max-w-lg px-6 sm:px-8 py-10 text-center">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="absolute inset-0 bg-[#d4af37]/20 rounded-full animate-pulse" />
              <AlertCircle className="relative h-14 w-14 text-[#d4af37]" />
            </div>
          </div>

          <h1 className="font-['Audiowide'] text-5xl sm:text-6xl font-bold text-gradient-gold mb-2 uppercase tracking-wider">404</h1>

          <h2 className="font-['Audiowide'] text-lg sm:text-xl font-bold text-white mb-4 uppercase tracking-wider">
            Página No Encontrada
          </h2>

          <p className="text-zinc-300 text-sm mb-8 leading-relaxed">
            Lo sentimos, la página que buscas no existe o fue movida a otra dirección.
          </p>

          <div
            id="not-found-button-group"
            className="flex flex-col sm:flex-row gap-3 justify-center"
          >
            <Button
              onClick={handleGoHome}
              className="btn-gold min-h-[44px] text-xs gap-2"
            >
              <Home className="w-4 h-4 shrink-0" />
              Ir al Inicio
            </Button>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
