import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, List, Upload, Trash2, Pencil } from 'lucide-react';
import { api } from '../lib/api';
import { Button, buttonClasses } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../lib/utils';

interface Course {
  id: number;
  name: string;
  semester: string;
}

interface Game {
  id: number;
  title: string;
  description: string;
  max_players: number;
  course_id: number;
  created_at: string;
}

export default function GamesPage() {
  const [games, setGames] = useState<Game[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [maxPlayers, setMaxPlayers] = useState('150');
  const [courseId, setCourseId] = useState<number | ''>('');
  const [saving, setSaving] = useState(false);
  const [showImportForm, setShowImportForm] = useState(false);
  const [importCourseId, setImportCourseId] = useState<number | ''>('');
  const [importing, setImporting] = useState(false);
  const [editingGame, setEditingGame] = useState<Game | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editMaxPlayers, setEditMaxPlayers] = useState('');
  const [editCourseId, setEditCourseId] = useState<number | ''>('');
  const [editSaving, setEditSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  async function load() {
    try {
      const [g, c] = await Promise.all([
        api.get<Game[]>('/game/games'),
        api.get<Course[]>('/game/my-courses'),
      ]);
      setGames(g);
      setCourses(c);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load games');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!courseId) return;
    setSaving(true);
    setError('');
    try {
      await api.post('/game/games', {
        title,
        description,
        max_players: Number(maxPlayers),
        course_id: courseId,
      });
      setTitle(''); setDescription(''); setMaxPlayers('150'); setCourseId('');
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create game');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(g: Game) {
    setEditingGame(g);
    setEditTitle(g.title);
    setEditDescription(g.description);
    setEditMaxPlayers(String(g.max_players));
    setEditCourseId(g.course_id);
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGame || !editCourseId) return;
    setEditSaving(true);
    setError('');
    try {
      await api.put(`/game/games/${editingGame.id}`, {
        title: editTitle,
        description: editDescription,
        max_players: Number(editMaxPlayers),
        course_id: editCourseId,
      });
      setEditingGame(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update game');
    } finally {
      setEditSaving(false);
    }
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !importCourseId) return;
    setImporting(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('course_id', String(importCourseId));
      const result = await api.postForm<{ game_id: number }>('/game/games/import', form);
      await load();
      navigate(`/games/${result.game_id}/questions`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
      setShowImportForm(false);
      setImportCourseId('');
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function deleteGame(id: number) {
    if (!confirm('Delete this game and all its sessions? This cannot be undone.')) return;
    try {
      await api.delete(`/game/games/${id}`);
      setGames((prev) => prev.filter((g) => g.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete game');
    }
  }

  return (
    <div className="mx-auto w-full p-6 pt-16 max-w-4xl">
      <Link to="/home" className={cn(buttonClasses({ variant: 'ghost', size: 'sm' }), '-ml-3 mb-4')}>
        <ArrowLeft size={14} aria-hidden="true" /> Back to Home
      </Link>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-heading-2 text-fg">Games</h2>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setShowImportForm(!showImportForm)}>
            <Upload size={14} className="mr-1" /> Import JSON
          </Button>
          <Button size="sm" onClick={() => setShowForm(!showForm)}>
            <Plus size={16} className="mr-1" /> New Game
          </Button>
        </div>
      </div>

      {error && <p className="text-danger-fg text-sm bg-danger-subtle rounded-md px-3 py-2 mb-4">{error}</p>}

      {showImportForm && (
        <Card className="mb-6">
          <CardHeader><h3 className="text-heading-3 text-fg">Import Game JSON</h3></CardHeader>
          <CardContent className="space-y-3">
            <div>
              <label className="block text-xs text-fg-muted mb-1">Course</label>
              <Select
                value={importCourseId}
                onChange={(e) => setImportCourseId(e.target.value ? Number(e.target.value) : '')}
              >
                <option value="">Select a course…</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} — {c.semester}</option>
                ))}
              </Select>
            </div>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
            <div className="flex gap-3">
              <Button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={!importCourseId || importing}
              >
                {importing ? 'Importing…' : 'Choose File…'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => { setShowImportForm(false); setImportCourseId(''); }}>
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {showForm && (
        <Card className="mb-6">
          <CardHeader><h3 className="text-heading-3 text-fg">Create Game</h3></CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-3">
              <Input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
              <Textarea
                placeholder="Description (optional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="resize-none"
                rows={3}
              />
              <div>
                <label className="block text-xs text-fg-muted mb-1">Course</label>
                <Select
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value ? Number(e.target.value) : '')}
                  required
                >
                  <option value="">Select a course…</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} — {c.semester}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs text-fg-muted mb-1">Max players</label>
                <Input
                  type="number"
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(e.target.value)}
                  min="1"
                  max="500"
                />
              </div>
              <div className="flex gap-3">
                <Button type="submit" disabled={saving || !courseId}>{saving ? 'Creating…' : 'Create'}</Button>
                <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {editingGame && (
        <Card className="mb-6">
          <CardHeader><h3 className="text-heading-3 text-fg">Edit Game</h3></CardHeader>
          <CardContent>
            <form onSubmit={handleEdit} className="space-y-3">
              <Input placeholder="Title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
              <Textarea
                placeholder="Description (optional)"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="resize-none"
                rows={3}
              />
              <div>
                <label className="block text-xs text-fg-muted mb-1">Course</label>
                <Select
                  value={editCourseId}
                  onChange={(e) => setEditCourseId(e.target.value ? Number(e.target.value) : '')}
                  required
                >
                  <option value="">Select a course…</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} — {c.semester}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs text-fg-muted mb-1">Max players</label>
                <Input
                  type="number"
                  value={editMaxPlayers}
                  onChange={(e) => setEditMaxPlayers(e.target.value)}
                  min="1"
                  max="500"
                />
              </div>
              <div className="flex gap-3">
                <Button type="submit" disabled={editSaving || !editCourseId}>{editSaving ? 'Saving…' : 'Save'}</Button>
                <Button type="button" variant="ghost" onClick={() => setEditingGame(null)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <p className="text-fg-muted">Loading…</p>
      ) : games.length === 0 ? (
        <p className="text-fg-muted">No games yet.</p>
      ) : (
        <div className="space-y-3">
          {games.map((g) => (
            <Card key={g.id} className="flex items-center justify-between bg-surface border border-border rounded-md px-4 py-3 hover:bg-surface-sunken">
              <div>
                <p className="font-semibold text-fg">{g.title}</p>
                {g.description && <p className="text-fg-muted text-sm mt-0.5 line-clamp-1">{g.description}</p>}
                <p className="text-fg-muted text-xs mt-0.5">Max {g.max_players} players</p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => startEdit(g)}
                >
                  <Pencil size={14} />
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate(`/games/${g.id}/questions`)}
                >
                  <List size={14} className="mr-1" /> Questions
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => void deleteGame(g.id)}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
