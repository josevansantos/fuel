import { Flame } from 'lucide-react';
import { NavLink, Route, Routes } from 'react-router';
import ChallengeListPage from '../pages/ChallengeListPage';
import ChallengePage from '../pages/ChallengePage';
import InterviewPage from '../pages/InterviewPage';
import InterviewSessionPage from '../pages/InterviewSessionPage';
import NotFoundPage from '../pages/NotFoundPage';
import SandboxPage from '../pages/SandboxPage';

const navLink = ({ isActive }: { isActive: boolean }) =>
  `px-3 py-1.5 rounded-md font-sans text-sm transition-colors ${
    isActive ? 'bg-tactical-raised text-tactical-text' : 'text-tactical-dim hover:text-tactical-text'
  }`;

export default function App() {
  return (
    <div className="min-h-full flex flex-col">
      <header className="border-b border-tactical-border bg-tactical-surface/80 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 md:px-6 h-14 flex items-center gap-4">
          <NavLink to="/" className="flex items-center gap-2 font-display text-lg font-bold text-tactical-text">
            <Flame className="w-5 h-5 text-signal-amber" aria-hidden /> Fuel
          </NavLink>
          <nav className="flex items-center gap-1" aria-label="Principal">
            <NavLink to="/" end className={navLink}>Desafios</NavLink>
            <NavLink to="/entrevista" className={navLink}>Entrevista simulada</NavLink>
            <NavLink to="/simulador" className={navLink}>Simulador livre</NavLink>
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<ChallengeListPage />} />
          <Route path="/desafios/:id" element={<ChallengePage />} />
          <Route path="/entrevista" element={<InterviewPage />} />
          <Route path="/entrevista/:id" element={<InterviewSessionPage />} />
          <Route path="/simulador" element={<SandboxPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </div>
  );
}
