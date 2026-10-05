import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Trash2, Pencil } from 'lucide-react';
import { api } from '../lib/api';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { Badge } from '../components/ui/badge';
import { segmentedOption, segmentedTrack } from '../components/ui/segmented';

interface CourseAccess { course_id: number; role: string }
interface UserDetail {
  id: string;
  username: string | null;
  netid: string | null;
  display_name: string | null;
  email: string | null;
  role: string;
  created_at: string;
  last_login: string | null;
  course_access: CourseAccess[];
}
interface Course { id: number; name: string; semester: string }

interface CourseSelection { id: number; role: 'HOST' | 'PLAYER'; checked: boolean }

export default function UserDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const [user, setUser] = useState<UserDetail | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [error, setError] = useState('');
  const [showCoursePanel, setShowCoursePanel] = useState(false);
  const [courseSelections, setCourseSelections] = useState<CourseSelection[]>([]);
  const [grantingCourses, setGrantingCourses] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  async function load() {
    try {
      const [u, cs] = await Promise.all([
        api.get<UserDetail>(`/admin/users/${userId}`),
        api.get<Course[]>('/admin/courses'),
      ]);
      setUser(u);
      setCourses(cs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user');
    }
  }

  useEffect(() => { void load(); }, [userId]);

  function openCoursePanel(availableCourses: Course[]) {
    setCourseSelections(availableCourses.map((c) => ({ id: c.id, role: 'HOST', checked: false })));
    setShowCoursePanel(true);
  }

  async function grantSelectedCourses() {
    const selected = courseSelections.filter((s) => s.checked);
    if (selected.length === 0) return;
    setGrantingCourses(true);
    setError('');
    try {
      await Promise.all(
        selected.map((s) => api.post(`/admin/users/${userId}/course-access`, { course_id: s.id, role: s.role }))
      );
      setShowCoursePanel(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grant access');
    } finally {
      setGrantingCourses(false);
    }
  }

  async function revokeCourseAccess(courseId: number) {
    try {
      await api.delete(`/admin/users/${userId}/course-access/${courseId}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke access');
    }
  }

  function startEdit(u: UserDetail) {
    setEditUsername(u.username ?? '');
    setEditDisplayName(u.display_name ?? '');
    setEditEmail(u.email ?? '');
    setEditPassword('');
    setEditRole(u.role);
    setEditing(true);
  }

  async function saveEdit() {
    if (!user) return;
    setEditSaving(true);
    setError('');
    try {
      const body: Record<string, string> = {};
      if (user.username !== null && editUsername !== user.username) body.username = editUsername;
      if (editDisplayName !== (user.display_name ?? '')) body.display_name = editDisplayName;
      if (editEmail !== (user.email ?? '')) body.email = editEmail;
      if (editPassword) body.password = editPassword;
      if (editRole !== user.role) body.role = editRole;
      await api.put(`/admin/users/${userId}`, body);
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user');
    } finally {
      setEditSaving(false);
    }
  }

  async function deleteUser() {
    if (!confirm('Delete this user? This cannot be undone.')) return;
    try {
      await api.delete(`/admin/users/${userId}`);
      navigate('/users');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user');
    }
  }

  if (!user) return <div className="p-6 text-fg-muted">{error || 'Loading\u2026'}</div>;

  const courseMap = Object.fromEntries(courses.map((c) => [c.id, c]));

  const grantedCourseIds = new Set(user.course_access.map((ca) => ca.course_id));
  const availableCourses = courses.filter((c) => !grantedCourseIds.has(c.id));

  const selectedCourseCount = courseSelections.filter((s) => s.checked).length;

  return (
    <div className="p-6 max-w-3xl space-y-6">
      <button
        onClick={() => navigate('/users')}
        className="flex items-center gap-2 text-fg-muted hover:text-fg text-sm"
      >
        <ArrowLeft size={14} /> Back to Users
      </button>

      {error && <p className="text-danger-fg text-sm bg-danger-subtle rounded-md px-3 py-2">{error}</p>}

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between">
            <div>
              <CardTitle>{user.display_name ?? user.username ?? user.netid}</CardTitle>
              <p className="text-fg-muted text-sm mt-0.5">
                {user.username && <span className="mr-3">@{user.username}</span>}
                {user.netid && <span className="mr-3">netid: {user.netid}</span>}
                <Badge tone={user.role === 'ADMIN' ? 'primary' : 'neutral'}>{user.role}</Badge>
              </p>
            </div>
            <div className="flex gap-2">
              {!editing && (
                <Button variant="secondary" size="sm" onClick={() => startEdit(user)}>
                  <Pencil size={14} className="mr-1" /> Edit
                </Button>
              )}
              {user.role !== 'ADMIN' && (
                <Button variant="destructive" size="sm" onClick={() => void deleteUser()}>
                  <Trash2 size={14} className="mr-1" /> Delete
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {editing ? (
            <div className="space-y-3 pt-1">
              {user.username !== null && (
                <div>
                  <label className="block text-xs text-fg-muted mb-1">Username</label>
                  <Input
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    placeholder="username"
                    className="text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs text-fg-muted mb-1">Display name</label>
                <Input
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  placeholder="Display name"
                  className="text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-fg-muted mb-1">Email</label>
                <Input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="email@example.com"
                  className="text-sm"
                />
              </div>
              {user.username !== null && (
                <div>
                  <label className="block text-xs text-fg-muted mb-1">New password <span className="text-fg-muted">(leave blank to keep current)</span></label>
                  <Input
                    type="password"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="New password"
                    className="text-sm"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs text-fg-muted mb-1">Role</label>
                <Select
                  className="w-auto text-sm"
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                >
                  <option value="USER">USER</option>
                  <option value="ADMIN">ADMIN</option>
                </Select>
              </div>
              <div className="flex gap-2 pt-1">
                <Button size="sm" onClick={() => void saveEdit()} disabled={editSaving}>
                  {editSaving ? 'Saving\u2026' : 'Save'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {user.email && <p className="text-fg-muted text-xs">{user.email}</p>}
              {user.netid && <p className="text-fg-muted text-xs">netid: {user.netid} (OAuth2 — not editable)</p>}
              <p className="text-fg-muted text-xs">
                Created {new Date(user.created_at).toLocaleDateString()}
                {user.last_login && ` \u00b7 Last login ${new Date(user.last_login).toLocaleDateString()}`}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Course access */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h3 className="text-heading-3 text-fg">Course Access</h3>
            {availableCourses.length > 0 && !showCoursePanel && (
              <Button size="sm" variant="secondary" onClick={() => openCoursePanel(availableCourses)}>
                Add Courses
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {user.course_access.length === 0 && !showCoursePanel && (
            <p className="text-fg-muted text-sm">No course access granted.</p>
          )}
          {user.course_access.map((ca) => {
            const course = courseMap[ca.course_id];
            return (
              <div key={ca.course_id} className="flex items-center justify-between">
                <span className="text-fg text-sm">
                  {course ? `${course.name} \u2014 ${course.semester}` : `Course ${ca.course_id}`}
                  <span className="ml-2 text-xs text-fg-muted">{ca.role}</span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => void revokeCourseAccess(ca.course_id)}>
                  <Trash2 size={12} />
                </Button>
              </div>
            );
          })}

          {showCoursePanel && (
            <div className="rounded-md border border-border bg-surface-sunken p-3 space-y-1">
              <div className="flex items-center gap-2 pb-1 mb-1 border-b border-border">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={courseSelections.every((s) => s.checked)}
                  onChange={(e) =>
                    setCourseSelections((prev) => prev.map((s) => ({ ...s, checked: e.target.checked })))
                  }
                />
                <span className="text-xs text-fg-muted flex-1">Select all</span>
                <span className="text-xs text-fg-muted w-20 text-center">Role</span>
              </div>
              {courseSelections.map((sel, i) => {
                const course = courseMap[sel.id];
                return (
                  <div key={sel.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={sel.checked}
                      onChange={(e) =>
                        setCourseSelections((prev) =>
                          prev.map((s, j) => j === i ? { ...s, checked: e.target.checked } : s)
                        )
                      }
                    />
                    <span className="flex-1 text-sm text-fg">
                      {course ? `${course.name} \u2014 ${course.semester}` : `Course ${sel.id}`}
                    </span>
                    <div className={segmentedTrack}>
                      <button
                        type="button"
                        aria-pressed={sel.role === 'HOST'}
                        className={segmentedOption(sel.role === 'HOST')}
                        onClick={() => setCourseSelections((prev) => prev.map((s, j) => j === i ? { ...s, role: 'HOST' } : s))}
                      >HOST</button>
                      <button
                        type="button"
                        aria-pressed={sel.role === 'PLAYER'}
                        className={segmentedOption(sel.role === 'PLAYER')}
                        onClick={() => setCourseSelections((prev) => prev.map((s, j) => j === i ? { ...s, role: 'PLAYER' } : s))}
                      >PLAYER</button>
                    </div>
                  </div>
                );
              })}
              <div className="flex gap-2 pt-2">
                <Button
                  size="sm"
                  onClick={() => void grantSelectedCourses()}
                  disabled={selectedCourseCount === 0 || grantingCourses}
                >
                  {grantingCourses ? 'Granting\u2026' : `Grant Selected (${selectedCourseCount})`}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setShowCoursePanel(false)}>Cancel</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
