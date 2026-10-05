import { QRCodeSVG } from 'qrcode.react';
import { Users } from 'lucide-react';
import { useGame } from './GameLayout';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';

export default function LobbyPage() {
  const { roomCode, gameTitle, playerCount, emitAdvance, autoAdvance, setAutoAdvance } = useGame();

  const playerJoinUrl = `${window.location.origin}/player/join?code=${roomCode}`;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8 gap-8">
      {/* Quiz name */}
      {gameTitle && (
        <h1 className="text-heading-1 text-fg text-center">{gameTitle}</h1>
      )}

      {/* Join instructions */}
      <p className="text-title text-fg-secondary uppercase tracking-widest">
        Scan QR code or go to <span className="text-fg">{window.location.host}/player</span>
      </p>

      {/* QR code + room code side by side */}
      <div className="flex items-center gap-10">
        <div className="bg-qr-plate rounded-md p-3">
          <QRCodeSVG value={playerJoinUrl} size={200} />
        </div>

        <div className="text-center">
          <p className="text-xl text-fg-muted uppercase tracking-widest mb-2">Room Code</p>
          <div className="bg-surface border-2 border-border-strong rounded-xl px-10 py-5 inline-block">
            <p className="text-8xl font-black tracking-widest text-fg font-mono">{roomCode}</p>
          </div>
        </div>
      </div>

      {/* Player count */}
      <div className="flex items-center gap-3 text-fg-secondary text-heading-3">
        <Users className="w-6 h-6 text-link" aria-hidden="true" />
        <span>
          {playerCount === 0
            ? 'Waiting for players to join…'
            : `${playerCount} player${playerCount !== 1 ? 's' : ''} joined`}
        </span>
      </div>

      {/* Auto-advance toggle */}
      {/* Track has a 2px border-strong edge in both states; knob travel is inset to match. */}
      <button
        type="button"
        role="switch"
        aria-checked={autoAdvance}
        className="flex items-center gap-3 group"
        onClick={() => setAutoAdvance(!autoAdvance)}
      >
        <div
          className={cn(
            'w-12 h-6 rounded-full border-2 border-border-strong transition-colors relative',
            autoAdvance ? 'bg-primary' : 'bg-surface-sunken'
          )}
        >
          <div
            className={cn(
              'absolute top-0.5 left-0.5 w-4 h-4 rounded-full transition-transform',
              autoAdvance ? 'translate-x-6 bg-on-primary' : 'translate-x-0 bg-fg'
            )}
          />
        </div>
        <span className="text-xl text-fg-muted group-hover:text-fg transition-colors select-none">
          Auto-advance — run game hands-free
        </span>
      </button>

      {/* Start button */}
      <Button size="xl" onClick={emitAdvance} disabled={playerCount === 0} className="px-12">
        {playerCount === 0 ? 'Waiting for players…' : 'Start Game'}
      </Button>
    </div>
  );
}
