import { BrowserRouter, Navigate, Route, Routes, useMatch } from 'react-router-dom';
import { ThemeToggle } from './components/ui/ThemeToggle';
import LoginPage from './pages/LoginPage';
import HomePage from './pages/HomePage';
import GamesPage from './pages/GamesPage';
import QuestionEditorPage from './pages/QuestionEditorPage';
import RosterPage from './pages/RosterPage';
import GameLayout from './pages/game/GameLayout';
import LobbyPage from './pages/game/LobbyPage';
import QuestionPage from './pages/game/QuestionPage';
import ResultsPage from './pages/game/ResultsPage';
import GameOverPage from './pages/game/GameOverPage';

function RequireAuth({ children }: { children: React.ReactNode }) {
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

// Every route except /game/* gets this fixed top-right toggle. On /game/* GameLayout renders the
// toggle itself, inside its responsive corner panel (or at the top right of its error screen).
function PaperThemeToggle() {
  const onGameRoute = useMatch('/game/:code/*');
  if (onGameRoute) return null;
  return <div className="fixed top-4 right-4 z-40"><ThemeToggle /></div>;
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/home" element={<RequireAuth><HomePage /></RequireAuth>} />
        <Route path="/games" element={<RequireAuth><GamesPage /></RequireAuth>} />
        <Route path="/games/:gameId/questions" element={<RequireAuth><QuestionEditorPage /></RequireAuth>} />
        <Route path="/courses/:courseId/roster" element={<RequireAuth><RosterPage /></RequireAuth>} />
        <Route path="/game/:code" element={<RequireAuth><GameLayout /></RequireAuth>}>
          <Route path="lobby" element={<LobbyPage />} />
          <Route path="question" element={<QuestionPage />} />
          <Route path="results" element={<ResultsPage />} />
          <Route path="gameover" element={<GameOverPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
      <PaperThemeToggle />
    </BrowserRouter>
  );
}
