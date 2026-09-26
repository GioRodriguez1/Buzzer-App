import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Gamepad2, ListChecks, Users, Download } from 'lucide-react';
import { api } from '../lib/api';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';

interface Course { id: number; name: string; semester: string }
interface Game { id: number; title: string }
interface SessionItem {
  session_id: string;
  room_code: string;
  status: string;
  game_title: string;
  course_name: string;
  course_semester: string;
}

export default function HomePage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [courseId, setCourseId] = useState<number | ''>('');
  const [gameId, setGameId] = useState<number | ''>('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([
      api.get<Course[]>('/game/my-courses'),
      api.get<Game[]>('/game/games'),
      api.get<SessionItem[]>('/game/my-sessions'),
    ]).then(([c, g, s]) => {
      setCourses(c);
      setGames(g);
      // ABANDONED sessions are deliberately excluded from this list — see
      // t4-ui-restructuring.md, "Frontend — Host".
      setSessions(s.filter((session) => session.status !== 'ABANDONED'));
      if (c.length === 1) setCourseId(c[0].id);
      if (g.length === 1) setGameId(g[0].id);
    }).catch(() => setError('Failed to load courses or games. Are you still logged in?'));
  }, []);

  async function deleteSession(sessionId: string) {
    try {
      await api.delete(`/game/sessions/${sessionId}`);
      setSessions(prev => prev.filter(s => s.session_id !== sessionId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete session');
    } finally {
      setConfirmDelete(null);
    }
  }

  async function downloadSummary(sessionId: string) {
    try {
      await api.download(`/game/sessions/${sessionId}/report`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download summary');
    }
  }

  async function downloadScores(sessionId: string) {
    try {
      await api.download(`/game/sessions/${sessionId}/export`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download scores');
    }
  }

  async function createRoom() {
    if (!courseId || !gameId) return;
    setError('');
    setLoading(true);
    try {
      const data = await api.post<{ room_code: string }>('/game/rooms', {
        course_id: courseId,
        game_id: gameId,
      });
      navigate(`/game/${data.room_code}/lobby`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room');
      setLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem('token');
    navigate('/login');
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 gap-4">
      <nav className="w-full max-w-lg flex gap-2">
        <Link
          to="/home"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-indigo-600 text-white"
        >
          <Gamepad2 size={14} /> Play
        </Link>
        <Link
          to="/games"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-slate-100"
        >
          <ListChecks size={14} /> Manage Games
        </Link>
        <button
          onClick={() => courseId && navigate(`/courses/${courseId}/roster`)}
          disabled={!courseId}
          title={!courseId ? 'Select a course below first' : undefined}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-slate-100 disabled:opacity-50 disabled:pointer-events-none"
        >
          <Users size={14} /> Roster
        </button>
      </nav>

      {sessions.length > 0 && (
        <Card className="w-full max-w-lg border-amber-500/40">
          <CardHeader>
            <h2 className="text-lg font-semibold text-amber-400">My Sessions</h2>
            <p className="text-slate-400 text-sm">Rejoin a live game, download a finished one, or create a new room below.</p>
          </CardHeader>
          <CardContent className="space-y-2">
            {sessions.map(s => (
              <div
                key={s.session_id}
                className="flex items-center justify-between rounded-lg bg-slate-800 border border-slate-700 px-4 py-3"
              >
                <div>
                  <p className="text-slate-100 font-medium">{s.game_title}</p>
                  <p className="text-slate-400 text-sm">{s.course_name} · {s.course_semester}</p>
                  <p className="text-slate-500 text-xs mt-0.5">
                    Room <span className="font-mono text-slate-300">{s.room_code}</span>
                    {' · '}
                    <span className={
                      s.status === 'IN_PROGRESS' ? 'text-green-400' :
                      s.status === 'COMPLETED' ? 'text-slate-400' :
                      'text-amber-400'
                    }>
                      {s.status === 'IN_PROGRESS' ? 'In Progress' : s.status === 'COMPLETED' ? 'Completed' : 'Lobby'}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {confirmDelete === s.session_id ? (
                    <>
                      <span className="text-red-400 text-xs">Delete all data?</span>
                      <Button size="sm" variant="destructive" onClick={() => deleteSession(s.session_id)}>
                        Confirm
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      {(s.status === 'LOBBY' || s.status === 'IN_PROGRESS') && (
                        <Button size="sm" variant="outline" onClick={() => navigate(`/game/${s.room_code}/lobby`)}>
                          Rejoin
                        </Button>
                      )}
                      {s.status === 'COMPLETED' && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => void downloadSummary(s.session_id)}>
                            <Download size={12} className="mr-1" /> Summary
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => void downloadScores(s.session_id)}>
                            <Download size={12} className="mr-1" /> Scores
                          </Button>
                        </>
                      )}
                      <Button size="sm" variant="destructive" onClick={() => setConfirmDelete(s.session_id)}>
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-slate-100">Create Game Room</h1>
              <p className="text-slate-400 text-sm mt-1">Select a course and quiz to begin</p>
            </div>
            <Button variant="ghost" size="sm" onClick={logout}>Sign Out</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1">Course</label>
            <select
              value={courseId}
              onChange={e => setCourseId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Select a course…</option>
              {courses.map(c => (
                <option key={c.id} value={c.id}>{c.name} — {c.semester}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1">Quiz</label>
            <select
              value={gameId}
              onChange={e => setGameId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">Select a quiz…</option>
              {games.map(g => (
                <option key={g.id} value={g.id}>{g.title}</option>
              ))}
            </select>
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <Button
            className="w-full"
            size="lg"
            onClick={createRoom}
            disabled={!courseId || !gameId || loading}
          >
            {loading ? 'Creating room…' : 'Create Room'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
