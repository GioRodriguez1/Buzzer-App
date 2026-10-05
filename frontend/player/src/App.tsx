import { BrowserRouter, Navigate, Route, Routes, useMatch } from 'react-router-dom';
import { ThemeToggle } from './components/ui/ThemeToggle';
import JoinPage from './pages/JoinPage';
import LoginPage from './pages/LoginPage';
import NamePage from './pages/NamePage';
import GameLayout from './pages/game/GameLayout';
import LobbyPage from './pages/game/LobbyPage';
import QuestionPage from './pages/game/QuestionPage';
import FeedbackPage from './pages/game/FeedbackPage';
import ResultsPage from './pages/game/ResultsPage';
import GameOverPage from './pages/game/GameOverPage';

// Every route except /game/* gets this fixed top-right toggle. On /game/* GameLayout renders the
// same toggle as the last child of its wrapper div, so there is exactly one per route.
function PaperThemeToggle() {
  const onGameRoute = useMatch('/game/:code/*');
  if (onGameRoute) return null;
  return <div className="fixed top-3 right-3 z-40"><ThemeToggle /></div>;
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route path="/join" element={<JoinPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/name/:code" element={<NamePage />} />
        <Route path="/game/:code" element={<GameLayout />}>
          <Route path="lobby" element={<LobbyPage />} />
          <Route path="question" element={<QuestionPage />} />
          <Route path="feedback" element={<FeedbackPage />} />
          <Route path="results" element={<ResultsPage />} />
          <Route path="gameover" element={<GameOverPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/join" replace />} />
      </Routes>
      <PaperThemeToggle />
    </BrowserRouter>
  );
}
