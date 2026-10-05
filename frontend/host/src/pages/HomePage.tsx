import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Gamepad2, ListChecks, Users, Download } from 'lucide-react';
import { api } from '../lib/api';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Select } from '../components/ui/select';
import { Badge, type BadgeTone } from '../components/ui/badge';
import { segmentedOption, segmentedTrack } from '../components/ui/segmented';
import { cn } from '../lib/utils';

interface Course { id: number; name: string; semester: string }
interface Game { id: number; title: string }
type SessionStatus = 'LOBBY' | 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';

// Same session-status → tone map as admin SessionsPage. ABANDONED is filtered out below,
// but the map stays total so the two copies read the same.
const STATUS_TONES: Record<SessionStatus, BadgeTone> = {
  LOBBY: 'neutral',
  IN_PROGRESS: 'success',
  COMPLETED: 'primary',
  ABANDONED: 'danger',
};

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
    <div className="min-h-screen flex flex-col items-center justify-center p-4 pt-16">
      {/* One centred column for the nav and both cards (T9 R16). */}
      <div className="w-full max-w-2xl flex flex-col gap-4">
        <nav className="w-full">
          <div className={segmentedTrack}>
          <Link
            to="/home"
            aria-current="page"
            className={cn(segmentedOption(true), 'gap-1.5')}
          >
            <Gamepad2 size={14} /> Play
          </Link>
          <Link
            to="/games"
            className={cn(segmentedOption(false), 'gap-1.5')}
          >
            <ListChecks size={14} /> Manage Games
          </Link>
          <button
            type="button"
            onClick={() => courseId && navigate(`/courses/${courseId}/roster`)}
            disabled={!courseId}
            title={!courseId ? 'Select a course below first' : undefined}
            className={cn(segmentedOption(false), 'gap-1.5 disabled:text-fg-disabled disabled:pointer-events-none')}
          >
            <Users size={14} /> Roster
          </button>
          </div>
        </nav>

        {sessions.length > 0 && (
          <Card className="w-full">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                My Sessions
                <Badge tone="warning">{sessions.length} saved</Badge>
              </CardTitle>
              <p className="text-fg-muted text-sm">Rejoin a live game, download a finished one, or create a new room below.</p>
            </CardHeader>
            <CardContent className="space-y-2">
              {sessions.map(s => (
                <div
                  key={s.session_id}
                  className="flex items-center justify-between rounded-md bg-surface border border-border px-4 py-3"
                >
                  <div>
                    <p className="text-fg font-medium">{s.game_title}</p>
                    <p className="text-fg-muted text-sm">{s.course_name} · {s.course_semester}</p>
                    <p className="text-fg-muted text-xs mt-0.5 flex items-center gap-1.5">
                      <span>Room <span className="font-mono text-fg-secondary">{s.room_code}</span></span>
                      <Badge tone={STATUS_TONES[s.status as SessionStatus] ?? 'neutral'}>
                        {s.status === 'IN_PROGRESS' ? 'In Progress' : s.status === 'COMPLETED' ? 'Completed' : 'Lobby'}
                      </Badge>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {confirmDelete === s.session_id ? (
                      <>
                        <span className="text-danger-fg text-xs">Delete all data?</span>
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
                          <Button size="sm" variant="secondary" onClick={() => navigate(`/game/${s.room_code}/lobby`)}>
                            Rejoin
                          </Button>
                        )}
                        {s.status === 'COMPLETED' && (
                          <>
                            <Button size="sm" variant="secondary" onClick={() => void downloadSummary(s.session_id)}>
                              <Download size={12} className="mr-1" /> Summary
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => void downloadScores(s.session_id)}>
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

        <Card className="w-full">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-heading-2 text-fg">Create Game Room</h1>
                <p className="text-fg-muted text-sm mt-1">Select a course and quiz to begin</p>
              </div>
              <Button variant="ghost" size="sm" onClick={logout}>Sign Out</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-fg-secondary mb-1">Course</label>
              <Select
                value={courseId}
                onChange={e => setCourseId(Number(e.target.value))}
              >
                <option value="">Select a course…</option>
                {courses.map(c => (
                  <option key={c.id} value={c.id}>{c.name} — {c.semester}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-sm font-medium text-fg-secondary mb-1">Quiz</label>
              <Select
                value={gameId}
                onChange={e => setGameId(Number(e.target.value))}
              >
                <option value="">Select a quiz…</option>
                {games.map(g => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </Select>
            </div>
            {error && <p className="text-danger-fg text-sm bg-danger-subtle rounded-md px-3 py-2">{error}</p>}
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
    </div>
  );
}
