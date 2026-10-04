import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { cn, isTokenExpired } from '../lib/utils';
import { Button, buttonClasses } from '../components/ui/button';
import { segmentedOption, segmentedTrack } from '../components/ui/segmented';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardHeader } from '../components/ui/card';

type Mode = 'guest' | 'netid' | 'local';

export default function NamePage() {
  const { code = '' } = useParams<{ code: string }>();
  const navigate = useNavigate();

  // Only treat the token as valid if it is present AND not expired
  const isAuthenticated = !isTokenExpired(localStorage.getItem('token'));
  const [mode, setMode] = useState<Mode>(isAuthenticated ? 'netid' : 'guest');

  // Guest fields — pre-fill from localStorage if available
  const [displayName, setDisplayName] = useState(() => localStorage.getItem('playerName') ?? '');
  const [email, setEmail] = useState(() => localStorage.getItem('playerEmail') ?? '');

  // Login fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleGuest(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api.post<{ access_token: string }>('/auth/guest', {
        display_name: displayName.trim(),
        email: email.trim().toLowerCase(),
        room_code: code,
      });
      localStorage.setItem('token', data.access_token);
      localStorage.setItem('playerName', displayName.trim());
      localStorage.setItem('playerEmail', email.trim().toLowerCase());
      navigate(`/game/${code}/lobby`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api.post<{ access_token: string }>('/auth/login', { username, password });
      localStorage.setItem('token', data.access_token);
      navigate(`/game/${code}/lobby`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 pt-16">
      <Card elevated className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-heading-3 text-fg text-center">Join Room {code}</h1>

          {/* Mode toggle — hidden when already authenticated */}
          {!isAuthenticated && (
            <div className={cn(segmentedTrack, 'mt-3')}>
              <button
                type="button"
                onClick={() => { setMode('guest'); setError(''); }}
                aria-pressed={mode === 'guest'}
                className={segmentedOption(mode === 'guest')}
              >
                Join as Guest
              </button>
              <button
                type="button"
                onClick={() => { setMode('netid'); setError(''); }}
                aria-pressed={mode === 'netid' || mode === 'local'}
                className={segmentedOption(mode === 'netid' || mode === 'local')}
              >
                Sign In
              </button>
            </div>
          )}
        </CardHeader>

        <CardContent>
          {mode === 'guest' && (
            <form onSubmit={handleGuest} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-fg-secondary mb-1">Display Name</label>
                <Input
                  type="text"
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  placeholder="Your name"
                  maxLength={50}
                  required
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-fg-secondary mb-1">Email</label>
                <Input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>
              {error && <p className="text-danger-fg text-sm text-center bg-danger-subtle rounded-md px-3 py-2">{error}</p>}
              <Button
                type="submit"
                className="w-full"
                size="lg"
                disabled={loading || !displayName.trim() || !email.trim()}
              >
                {loading ? 'Joining…' : 'Join Game'}
              </Button>
            </form>
          )}

          {mode === 'netid' && (
            <div className="space-y-3">
              {isAuthenticated ? (
                /* Already signed in via OAuth2 — go straight to lobby */
                <Button
                  className="w-full"
                  size="lg"
                  onClick={() => navigate(`/game/${code}/lobby`)}
                >
                  Join Game
                </Button>
              ) : (
                /* Trigger OAuth2 — save room code so we can return here after auth */
                <a
                  href="/api/auth/oauth2-callback?redirect_to=/player/login"
                  onClick={() => sessionStorage.setItem('joinRoomCode', code)}
                  className={cn(buttonClasses({ variant: 'primary', size: 'lg' }), 'w-full')}
                >
                  Sign in with UW NetID
                </a>
              )}
              {error && <p className="text-danger-fg text-sm text-center bg-danger-subtle rounded-md px-3 py-2">{error}</p>}
              {!isAuthenticated && (
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => { setMode('local'); setError(''); }}
                >
                  Use local account instead
                </Button>
              )}
            </div>
          )}

          {mode === 'local' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <Input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="Username"
                autoComplete="username"
                required
                autoFocus
              />
              <Input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Password"
                autoComplete="current-password"
                required
              />
              {error && <p className="text-danger-fg text-sm text-center bg-danger-subtle rounded-md px-3 py-2">{error}</p>}
              <Button
                type="submit"
                className="w-full"
                size="lg"
                disabled={loading || !username || !password}
              >
                {loading ? 'Signing in…' : 'Sign In & Join'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => { setMode('netid'); setError(''); }}
              >
                ← Back to NetID sign in
              </Button>
            </form>
          )}

          <Button
            type="button"
            variant="ghost"
            className="w-full mt-3"
            onClick={() => navigate('/join')}
          >
            ← Different room code
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
